import { Image, type ImageSourcePropType } from 'react-native';

const art: Record<string, ImageSourcePropType> = {
  tasks: require('../../../assets/orbit/tasks.png'),
  goals: require('../../../assets/orbit/goals.png'),
  journal: require('../../../assets/orbit/journal.png'),
  effect: require('../../../assets/orbit/effect.png'),
  chats: require('../../../assets/orbit/chats.png'),
  meetings: require('../../../assets/orbit/meetings.png'),
  library: require('../../../assets/orbit/library.png'),
  summary: require('../../../assets/orbit/summary.png'),
  settings: require('../../../assets/orbit/settings.png'),
};

export function OrbitIcon({ name, size }: { name: string; size: number }) {
  return <Image accessible={false} source={art[name]} resizeMode="contain" style={{ width: size, height: size }} />;
}
