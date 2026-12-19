import React, { useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, SafeAreaView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/useTheme';
import { REMINDER_FILTERS, type ReminderFilter, type ReminderPerson } from '../../utils/reminders';
import { Avatar } from '../common/Avatar';

interface Props {
  visible: boolean;
  people: ReminderPerson[];
  selectedKey: string | null;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSelect: (key: string | null) => void;
  onClose: () => void;
  focusSearch: boolean;
  selectedFilter: ReminderFilter;
  onFilterChange: (filter: ReminderFilter) => void;
  onClearFilters: () => void;
  hasFilters: boolean;
  allReminders: boolean;
  onViewAll: () => void;
}

export const PersonFilterSheet: React.FC<Props> = ({ visible, people, selectedKey, searchQuery, onSearchChange, onSelect, onClose,
  focusSearch, selectedFilter, onFilterChange, onClearFilters, hasFilters, allReminders, onViewAll }) => {
  const { colors } = useTheme();
  const searchInput = useRef<TextInput>(null);
  const [query, setQuery] = useState('');
  const close = () => { setQuery(''); onClose(); };
  const select = (key: string | null) => { onSelect(key); };
  const filtered = people.filter((person) => `${person.name} ${person.phone || ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const renderRow = (person: ReminderPerson | null) => {
    const selected = selectedKey === (person?.key ?? null);
    return (
      <TouchableOpacity onPress={() => select(person?.key ?? null)} activeOpacity={0.75}
        accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={person?.name || 'Everyone'}
        style={[styles.personRow, { borderBottomColor: colors.borderLight }]}>
        {person ? <Avatar initials={person.initials} size={40} /> : (
          <View style={[styles.everyoneIcon, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="people-outline" size={22} color={colors.primary} />
          </View>
        )}
        <View style={styles.personCopy}>
          <Text style={[styles.personName, { color: colors.textPrimary }]}>{person?.name || 'Everyone'}</Text>
          {person?.phone && <Text style={[styles.phone, { color: colors.textSecondary }]}>{person.phone}</Text>}
        </View>
        <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={23} color={selected ? colors.primary : colors.textMuted} />
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close} statusBarTranslucent
      onShow={() => { if (focusSearch) searchInput.current?.focus(); }}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable onPress={close} style={[StyleSheet.absoluteFill, styles.scrim]} accessibilityRole="button" accessibilityLabel="Close filters" />
        <SafeAreaView style={[styles.sheet, { backgroundColor: colors.bgSurface }]} accessibilityViewIsModal>
          <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
          <View style={styles.headingRow}>
            <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>Filters</Text>
            <TouchableOpacity onPress={() => { onClearFilters(); setQuery(''); }} disabled={!hasFilters && !query}
              accessibilityRole="button" accessibilityLabel="Reset all reminder filters" accessibilityState={{ disabled: !hasFilters && !query }}
              style={styles.resetButton}>
              <Text style={{ color: hasFilters || query ? colors.primary : colors.textMuted }}>Reset</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={close} style={styles.closeButton} accessibilityRole="button" accessibilityLabel="Close filters">
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <FlatList data={filtered} keyExtractor={(person) => person.key} renderItem={({ item }) => renderRow(item)}
            keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
            ListHeaderComponent={<View>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Changes apply immediately. Reset to clear your filters.</Text>
          <View style={[styles.search, { backgroundColor: colors.bgSearch, borderColor: colors.borderDefault }]}>
            <Ionicons name="search-outline" size={20} color={colors.textSecondary} />
            <TextInput ref={searchInput} value={searchQuery} onChangeText={onSearchChange} placeholder="Search reminders" accessibilityLabel="Search reminders"
              placeholderTextColor={colors.textSecondary} autoCorrect={false} autoCapitalize="none"
              style={[styles.searchInput, { color: colors.textPrimary }]} />
            {searchQuery.length > 0 && <TouchableOpacity onPress={() => onSearchChange('')} style={styles.clearSearch} accessibilityRole="button" accessibilityLabel="Clear reminder search">
              <Ionicons name="close-circle" size={19} color={colors.textSecondary} />
            </TouchableOpacity>}
          </View>
          <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>Status</Text>
          <View style={styles.statusOptions}>
            {REMINDER_FILTERS.filter((filter) => filter !== 'Today').map((filter) => <TouchableOpacity key={filter}
              onPress={() => onFilterChange(filter)} accessibilityRole="radio" accessibilityLabel={filter === 'All' ? 'All statuses' : filter}
              accessibilityState={{ checked: selectedFilter === filter }}
              style={[styles.statusOption, { borderColor: selectedFilter === filter ? colors.primary : colors.borderDefault,
                backgroundColor: selectedFilter === filter ? colors.primaryLight : colors.bgSurface }]}>
              <Text style={{ color: selectedFilter === filter ? colors.primary : colors.textSecondary }}>{filter === 'All' ? 'All statuses' : filter}</Text>
            </TouchableOpacity>)}
          </View>
          <TouchableOpacity onPress={onViewAll} accessibilityRole="button" accessibilityLabel="Browse all reminders across dates"
            style={[styles.browseAll, { borderColor: colors.borderDefault }]}>
            <Ionicons name="list-outline" size={20} color={colors.primary} />
            <View style={styles.personCopy}>
              <Text style={[styles.personName, { color: colors.textPrimary }]}>All reminders</Text>
              <Text style={[styles.phone, { color: colors.textSecondary }]}>Browse across dates with your search and person filter.</Text>
            </View>
            <Ionicons name={allReminders && selectedFilter === 'All' ? 'checkmark-circle' : 'chevron-forward'} size={21} color={colors.primary} />
          </TouchableOpacity>
          <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>Person</Text>
          <View style={[styles.search, { backgroundColor: colors.bgSearch, borderColor: colors.borderDefault }]}>
            <Ionicons name="search-outline" size={20} color={colors.textSecondary} />
            <TextInput value={query} onChangeText={setQuery} placeholder="Search people" accessibilityLabel="Search people"
              placeholderTextColor={colors.textSecondary} autoCorrect={false} autoCapitalize="none"
              style={[styles.searchInput, { color: colors.textPrimary }]} />
            {query.length > 0 && <TouchableOpacity onPress={() => setQuery('')} style={styles.clearSearch} accessibilityRole="button" accessibilityLabel="Clear people search">
              <Ionicons name="close-circle" size={19} color={colors.textSecondary} />
            </TouchableOpacity>}
          </View>
          {renderRow(null)}
          </View>}
            ListEmptyComponent={<Text style={[styles.empty, { color: colors.textSecondary }]}>{query.trim() ? 'No people match your search.' : 'People from your reminders will appear here.'}</Text>}
            style={styles.list} />
          <TouchableOpacity onPress={close} accessibilityRole="button" style={[styles.doneButton, { backgroundColor: colors.primary }]}>
            <Text style={[styles.doneText, { color: colors.primaryTextOnDark }]}>Done</Text>
          </TouchableOpacity>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  scrim: { backgroundColor: 'rgba(0, 0, 0, 0.42)' },
  sheet: { width: '100%', maxWidth: 560, height: '78%', maxHeight: 680, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingBottom: 12 },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 12 },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 23, lineHeight: 30, fontFamily: 'Roboto_700Bold', flex: 1 },
  closeButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  resetButton: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  statusOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  statusOption: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, justifyContent: 'center' },
  browseAll: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderWidth: 1, borderRadius: 12, marginBottom: 20 },
  doneButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, marginTop: 12 },
  doneText: { fontSize: 15, fontFamily: 'Roboto_500Medium' },
  subtitle: { fontSize: 14, lineHeight: 20, marginBottom: 18 },
  sectionLabel: { fontSize: 12, lineHeight: 18, fontFamily: 'Roboto_500Medium', marginBottom: 6 },
  search: { flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 4, borderWidth: 1, borderRadius: 12, gap: 8, minHeight: 46, marginBottom: 10 },
  searchInput: { flex: 1, fontSize: 15, paddingVertical: 12, minWidth: 0 },
  clearSearch: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  list: { flex: 1 },
  personRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, minHeight: 64, borderBottomWidth: StyleSheet.hairlineWidth, gap: 12 },
  everyoneIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  personCopy: { flex: 1 },
  personName: { fontSize: 16, lineHeight: 22 },
  phone: { fontSize: 12, lineHeight: 18, marginTop: 2 },
  empty: { paddingVertical: 24, textAlign: 'center', fontSize: 14 },
});
