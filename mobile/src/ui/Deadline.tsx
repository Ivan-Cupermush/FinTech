import React from 'react';
import { Text, View } from 'react-native';
import { deadlineParts } from '../lib/deadline';

/** The rail is the only visible deadline on a list row. No clock for a date-only value. */
export function Deadline({ value, label, color, line }: { value?: string | null; label?: string; color: string; line: string }) {
  const d = deadlineParts(value);
  return (
    <View
      accessible
      accessibilityLabel={[label, d?.full ?? 'Без срока'].filter(Boolean).join(' ')}
      style={{
        minWidth: 58,
        maxWidth: '29%',
        paddingLeft: 10,
        borderLeftWidth: 1,
        borderLeftColor: line,
        alignItems: 'center',
        justifyContent: 'center',
        alignSelf: 'stretch',
        gap: 2,
      }}
    >
      {!!label && <Text style={{ color, fontSize: 10, textAlign: 'center', fontWeight: '600' }}>{label}</Text>}
      {d ? (
        <>
          <Text
            style={{ color, fontVariant: ['tabular-nums'], fontSize: 23, letterSpacing: -0.65, lineHeight: 27, fontWeight: '800' }}
          >
            {d.day}
          </Text>
          <Text style={{ color, fontSize: 12, fontWeight: '600' }}>{d.month}</Text>
          {!!d.time && (
            <Text style={{ color, fontVariant: ['tabular-nums'], fontSize: 12, fontWeight: '700', marginTop: 6 }}>{d.time}</Text>
          )}
        </>
      ) : (
        <Text style={{ color, fontSize: 12, textAlign: 'center' }}>Без{'\n'}срока</Text>
      )}
    </View>
  );
}
