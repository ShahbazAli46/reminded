import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAppAlert } from './AppAlert';
import { useTheme } from '../../theme/useTheme';
import { canMoveReminder, generateIntervalReminders, intervalReminderOffsets, reminderDayLabel, shiftReminderDay } from '../../utils/intervalReminders';

export interface IntervalReminderDraft { dueAt: number; dates: Date[] }
interface Props { due: Date; onChange: (value: IntervalReminderDraft | null) => void }

export const IntervalReminderEditor: React.FC<Props> = ({ due, onChange }) => {
  const { colors } = useTheme();
  const showAlert = useAppAlert();
  const [interval, setInterval] = useState('5');
  const [dates, setDates] = useState<Date[]>([]);
  const [adjusted, setAdjusted] = useState(false);
  const [error, setError] = useState('');
  const [generatedInterval, setGeneratedInterval] = useState('');
  const [generatedDue, setGeneratedDue] = useState<number | null>(null);
  const stale = generatedDue !== due.getTime() || generatedInterval !== interval;
  useEffect(() => {
    onChange(null);
    if (dates.length) setError('The due date changed. Generate reminder dates again.');
  }, [due.getTime()]);

  const generate = () => {
    const apply = () => {
      try {
        const next = generateIntervalReminders(due, interval);
        intervalReminderOffsets(next, due);
        setDates(next); setGeneratedInterval(interval); setGeneratedDue(due.getTime());
        setAdjusted(false); setError(''); onChange({ dueAt: due.getTime(), dates: next });
      } catch (err) { setError((err as Error).message); onChange(null); }
    };
    if (adjusted) showAlert({
      icon: 'refresh-outline',
      title: 'Reset adjusted dates?',
      message: 'Generating again replaces the reminder dates you changed.',
      cancelLabel: 'Keep dates',
      onCancel: () => {
        if (generatedDue === due.getTime()) {
          setInterval(generatedInterval); setError(''); onChange({ dueAt: generatedDue, dates });
        }
      },
      confirmLabel: 'Reset dates',
      onConfirm: apply,
    });
    else apply();
  };
  const changeInterval = (value: string) => { setInterval(value); onChange(null); setError('Generate dates to apply this interval.'); };
  const move = (index: number, direction: -1 | 1) => {
    if (stale || !canMoveReminder(dates, index, direction)) return;
    const next = dates.map((date, i) => i === index ? shiftReminderDay(date, direction) : date);
    setDates(next); setAdjusted(true); onChange({ dueAt: due.getTime(), dates: next });
  };
  const number = Number(interval);
  const stepper = (label: string, glyph: string, onPress: () => void, disabled = false) => (
    <TouchableOpacity onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled }} style={[styles.stepper, { backgroundColor: colors.primaryLight, opacity: disabled ? 0.35 : 1 }]}>
      <Text style={[styles.stepperText, { color: colors.primary }]}>{glyph}</Text>
    </TouchableOpacity>
  );
  return <View style={[styles.container, { borderColor: colors.borderDefault, backgroundColor: colors.bgCard }]}>
    <Text style={[styles.label, { color: colors.textPrimary }]}>Repeat reminders until due</Text>
    <Text style={[styles.help, { color: colors.textSecondary }]}>Choose a gap in days, then review the dates. The due-time reminder is always included.</Text>
    <View style={styles.intervalRow}>
      <Text style={[styles.body, { color: colors.textPrimary }]}>Remind every</Text>
      {stepper('Decrease days between reminders', '−', () => changeInterval(String(number - 1)), !Number.isSafeInteger(number) || number <= 1)}
      <TextInput value={interval} onChangeText={changeInterval} keyboardType="number-pad" maxLength={7}
        accessibilityLabel="Days between reminders" selectTextOnFocus
        style={[styles.input, { color: colors.textPrimary, borderColor: colors.borderDefault }]} />
      {stepper('Increase days between reminders', '+', () => changeInterval(String((Number.isSafeInteger(number) ? number : 0) + 1)), number >= 3650)}
      <Text style={[styles.body, { color: colors.textPrimary }]}>days</Text>
    </View>
    <TouchableOpacity onPress={generate} accessibilityRole="button" style={[styles.generate, { backgroundColor: colors.primary }]}>
      <Text style={[styles.generateText, { color: colors.primaryTextOnDark }]}>{dates.length ? 'Generate dates again' : 'Generate reminder dates'}</Text>
    </TouchableOpacity>
    {!!error && <Text accessibilityRole="alert" style={[styles.help, { color: colors.textError }]}>{error}</Text>}
    {dates.length > 0 && <Text style={[styles.help, { color: colors.textSecondary }]}>{dates.length} reminders{stale ? ' · Dates need updating' : ''}</Text>}
    {!stale && dates.map((date, index) => {
      const last = index === dates.length - 1;
      return <View key={index} style={[styles.dateRow, { borderTopColor: colors.borderDefault }]}>
        <View style={styles.dateCopy}>
          <Text style={[styles.date, { color: colors.textPrimary }]}>{date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · {date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</Text>
          <Text style={[styles.help, { color: colors.textSecondary }]}>{reminderDayLabel(date, due)}</Text>
          {last && <Text style={[styles.help, { color: colors.textSecondary }]}>Change the task's due date to move this reminder.</Text>}
        </View>
        {!last && <View style={styles.rowButtons}>
          {stepper(`Move reminder ${index + 1} one day earlier`, '−', () => move(index, -1), !canMoveReminder(dates, index, -1))}
          {stepper(`Move reminder ${index + 1} one day later`, '+', () => move(index, 1), !canMoveReminder(dates, index, 1))}
        </View>}
      </View>;
    })}
    <Text style={[styles.help, { color: colors.textSecondary }]}>− / + moves a date one day earlier / later. Dates stay between their neighbours. Up to 30 reminders per task.</Text>
  </View>;
};

const styles = StyleSheet.create({
  container: { borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 12, marginBottom: 24 },
  label: { fontSize: 15, fontFamily: 'Roboto_500Medium', lineHeight: 22 },
  help: { fontSize: 12, lineHeight: 18, marginTop: 4 },
  body: { fontSize: 13 },
  intervalRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginVertical: 12 },
  stepper: { minWidth: 44, minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  stepperText: { fontSize: 22, lineHeight: 28 },
  input: { width: 52, minHeight: 44, borderWidth: 1, borderRadius: 8, textAlign: 'center', fontSize: 16, paddingHorizontal: 4 },
  generate: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, padding: 8 },
  generateText: { fontSize: 14, fontFamily: 'Roboto_500Medium' },
  dateRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, borderTopWidth: 1, marginTop: 12, paddingTop: 12 },
  dateCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 170 },
  date: { fontSize: 14, lineHeight: 21, fontFamily: 'Roboto_500Medium' },
  rowButtons: { flexDirection: 'row', gap: 4 },
});
