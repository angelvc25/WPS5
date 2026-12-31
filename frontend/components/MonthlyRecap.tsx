import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useTranslation } from '@/contexts/LanguageContext';
import { monthlyActivity, readSessions } from '@/services/monthlyActivity';
import { formatPlaytime } from '@/services/playtimeService';

export function MonthlyRecap({ profile, s, offset, setOffset, showSessions, showTrophies, toggleSessions }: {
  showSessions: boolean; showTrophies: boolean; toggleSessions: () => void;
  profile: string; s: (n: number) => number; offset: number; setOffset: (n: number) => void }) {
  const { t, language } = useTranslation();
  const [list] = useState(() => readSessions(profile));
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const data = monthlyActivity(list, date);
  const recent = list.filter(item => item.end > +date && item.start < +new Date(date.getFullYear(), date.getMonth() + 1, 1))
    .slice(-5).reverse();
  const label = { color: '#c4ccda', fontSize: s(17) };
  const time = (ms: number) => formatPlaytime(Math.max(1, Math.round(ms / 60000)), t);
  return <View style={{ marginVertical: s(14), padding: s(22), borderRadius: s(16), backgroundColor: 'rgba(25,35,52,0.82)', gap: s(12) }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(20) }}>
      <Text style={{ ...label, color: 'white', fontSize: s(22), flex: 1 }}>{t('profile.month')}</Text>
      <TouchableOpacity disabled={offset >= 11} onPress={() => setOffset(offset + 1)} hitSlop={10}><Text style={{ ...label, opacity: offset >= 11 ? .3 : 1 }}>◀</Text></TouchableOpacity>
      <Text style={label}>{date.toLocaleDateString(language, { month: 'long', year: 'numeric' })}</Text>
      <TouchableOpacity disabled={!offset} onPress={() => setOffset(offset - 1)} hitSlop={10}><Text style={{ ...label, opacity: offset ? 1 : .3 }}>▶</Text></TouchableOpacity>
    </View>
    <Text style={label}>{data.sessions ? [time(data.total), data.sessions + ' ' + t('profile.sessions'), data.days + ' ' + t('profile.days'), data.games.length + ' ' + t('profile.games')].join('    ·    ') : t('profile.emptyMonth')}</Text>
    {data.sessions > 0 && <TouchableOpacity onPress={toggleSessions} accessibilityRole="button">
      <Text style={{ ...label, color: '#91d9ff' }}>{showSessions ? t('profile.month') : t('recap.recent')}  ›</Text>
    </TouchableOpacity>}
    {showSessions ? recent.map(item => (
      <View key={item.game + item.start} style={{ flexDirection: 'row', alignItems: 'center', gap: s(16) }}>
        <Text style={label}>{new Date(item.start).toLocaleString(language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>
        <Text style={{ ...label, flex: 1 }} numberOfLines={1}>{item.title}</Text>
        {showTrophies && !!item.gained && <Text style={label}>{t('profile.trophies')} +{item.gained}</Text>}
        <Text style={label}>{time(item.end - item.start)}</Text>
      </View>
    )) : data.games.slice(0,3).map((game,i) => <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: s(16) }}>
      <Text numberOfLines={1} style={{ ...label, flex: 1 }}>{game.title}</Text>
      <View style={{ flex: 2, borderRadius: 4, backgroundColor: '#ffffff20' }}>
        <View style={{ width: (100 * game.ms / data.total + '%') as `${number}%`, height: s(7), borderRadius: 4, backgroundColor: '#71d4ff' }} />
      </View>
      <Text style={label}>{time(game.ms)}</Text>
    </View>)}
  </View>;
}
