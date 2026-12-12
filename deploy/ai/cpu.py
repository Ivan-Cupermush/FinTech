"""Reproducible CPU test on a development machine. Never reads the server .env."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess as sp
import sys
import time
import urllib.request
import venv

ROOT = Path(__file__).resolve().parents[2]
HOST = '127.0.0.1:11435'
URL = 'http://' + HOST
MODELS = ('qwen3:8b', 'bge-m3:latest')
WHISPER = 'dropbox-dash/faster-whisper-large-v3-turbo'
REVISION = '0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf'
WHISPER_SHA256 = 'e76620f83d5f5b69efd3d87e3dc180c1bd21df9fbebacfd4335e5e1efcc018da'
BUDGET = 25_000_000_000
HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def prepare(home):
    env = home / 'asr'
    python = env / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
    if not python.is_file():
        venv.create(env, with_pip=True)
    sp.run([python, '-m', 'pip', 'install', 'faster-whisper==1.2.1', 'huggingface_hub>=1,<2',
            'httpx[socks]', 'psutil>=6,<8'], check=True)
    sp.run([python.parent / ('hf.exe' if os.name == 'nt' else 'hf'), 'download',
            WHISPER, '--revision', REVISION, '--local-dir', home / 'model'], check=True)
    if not (ROOT / 'node_modules').exists():
        sp.run([shutil.which('npm.cmd' if os.name == 'nt' else 'npm') or 'npm', 'ci'], cwd=ROOT, check=True)
    return python


def tags(server):
    for _ in range(60):
        if server.poll() is not None:
            break
        try:
            with HTTP.open(URL + '/api/tags', timeout=2) as res:
                return {m['name']: m for m in json.load(res)['models']}
        except OSError:
            time.sleep(.25)
    raise RuntimeError('Не удалось запустить локальную Ollama на ' + HOST)


def stop(proc):
    import psutil
    if proc.poll() is not None:
        return
    try:
        children = psutil.Process(proc.pid).children(recursive=True)
    except psutil.NoSuchProcess:
        return
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except sp.TimeoutExpired:
        proc.kill()
        proc.wait()
    for child in children:
        try:
            child.kill()
        except psutil.NoSuchProcess:
            pass


def measure(audio, env, server):
    import psutil
    root = psutil.Process()
    peak = 0
    available = psutil.virtual_memory().available
    command = ['node', '--import', 'tsx', 'server/src/benchmark-ai.ts', audio]
    worker = sp.Popen(command, env=env, cwd=ROOT, stdout=sp.PIPE)
    try:
        while worker.poll() is None:
            if server.poll() is not None:
                raise RuntimeError('Ollama завершила работу')
            rss = 0
            for proc in [root, *root.children(recursive=True)]:
                try:
                    rss += proc.memory_info().rss
                except psutil.NoSuchProcess:
                    pass
            peak = max(peak, rss)
            available = min(available, psutil.virtual_memory().available)
            if rss > BUDGET or available < 512 * 1024**2:
                raise RuntimeError('Замер остановлен по памяти. Пик RSS %.2f ГБ, доступно %.2f ГБ'
                                   % (peak / 1e9, available / 1e9))
            time.sleep(.25)
        if worker.returncode:
            raise RuntimeError('Тест не завершён')
        result = json.loads(worker.stdout.read())
        result.update(peak_rss_bytes=peak, min_available_bytes=available, budget_bytes=BUDGET)
        return result
    finally:
        stop(worker)
        worker.stdout.close()


def benchmark(args):
    home = args.home
    with (home / 'model/model.bin').open('rb') as weights:
        if hashlib.file_digest(weights, 'sha256').hexdigest() != WHISPER_SHA256:
            raise RuntimeError('Контрольная сумма Whisper не совпала. Проверьте ревизию модели.')
    env = dict(os.environ, OLLAMA_HOST=HOST, OLLAMA_URL=URL, OLLAMA_NO_CLOUD='1',
               OLLAMA_NUM_PARALLEL='1', OLLAMA_MAX_LOADED_MODELS='1', OLLAMA_NOPRUNE='1',
               LLAMA_ARG_CACHE_RAM='0',
               OLLAMA_DEBUG='0', OLLAMA_DEBUG_LOG_REQUESTS='0', NODE_USE_ENV_PROXY='0',
               OLLAMA_CHAT_MODEL=MODELS[0], OLLAMA_EMBED_MODEL='bge-m3', OLLAMA_TIMEOUT_MS='240000',
               MEETING_PYTHON=sys.executable, MEETING_MODEL=str(home / 'model'),
               MEETING_SCRIPT=str(ROOT / 'deploy/ai/transcribe.py'), HF_HUB_OFFLINE='1')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 11435))
    server = sp.Popen(['ollama', 'serve'], env=env, stdout=sp.DEVNULL, stderr=sp.DEVNULL)
    try:
        installed = tags(server)
        for name in MODELS:
            if name not in installed:
                if args.mode == 'test':
                    raise RuntimeError('Нет локальной модели ' + name + '. Выполните run.')
                sp.run(['ollama', 'pull', name], env=env, check=True)
        installed = tags(server)
        if not all(name in installed for name in MODELS):
            raise RuntimeError('Проверьте установку Qwen3 и BGE-M3')
        if not installed[MODELS[0]]['details']['quantization_level'].startswith('Q4'):
            raise RuntimeError('Для замера нужна Qwen3 8B Q4')
        print('Начинаю замер на CPU. Загрузка моделей из сети в замер не входит.', flush=True)
        result = measure(args.audio, env, server)
        result['model_digests'] = {name: installed[name]['digest'] for name in MODELS}
        result['whisper_revision'] = REVISION
        report = home / ('result-' + time.strftime('%Y%m%d-%H%M%S') + '.json')
        report.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
        print('Запись %.1f с. Расшифровка %.1f с. Разбор %.1f с. Вместе %.1f с. Черновиков %d.'
              % tuple(result[k] for k in ('audio_seconds', 'asr_seconds', 'extraction_seconds',
                                          'meeting_seconds', 'drafts')))
        print('Пиковая сумма RSS %.2f ГБ. Минимум доступной памяти %.2f ГБ.'
              % (result['peak_rss_bytes'] / 1e9, result['min_available_bytes'] / 1e9))
        print('Отчёт:', report)
        if not (result['exact_quote'] and result['refused_unknown']):
            raise RuntimeError('Проверка базы знаний не пройдена. Подробности в отчёте.')
        print('Проверка цитаты и отказа при отсутствии сведений пройдена.')
    finally:
        stop(server)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['run', 'test'], help='run — подготовка и тест, test — только локальный тест')
    parser.add_argument('audio', type=Path)
    parser.add_argument('--home', type=Path, default=Path.home() / 'offix-ai-test')
    parser.add_argument('--worker', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    args.home, args.audio = args.home.resolve(), args.audio.resolve()
    if not args.audio.is_file() or not 0 < args.audio.stat().st_size <= 96 * 1024**2:
        parser.error('Нужна запись до 96 МиБ')
    if sys.version_info < (3, 11):
        parser.error('Нужен Python 3.11 или новее')
    if not shutil.which('ollama') or not shutil.which('node'):
        parser.error('Установите Ollama и Node.js 22 или новее')
    if args.worker:
        benchmark(args)
        return
    python = (prepare(args.home) if args.mode == 'run' else
              args.home / 'asr' / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python'))
    if not python.is_file() or not (args.home / 'model/model.bin').is_file():
        parser.error('Нет окружения или модели. Выполните run.')
    sys.exit(sp.call([python, '-I', __file__, *sys.argv[1:], '--worker']))


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, OSError, sp.CalledProcessError) as exc:
        sys.exit(str(exc))
