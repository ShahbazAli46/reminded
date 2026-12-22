import { expect, mock, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const platform = { OS: 'android' };
let modal, buttons;
const container = ({ children }) => children;
mock.module('react-native', () => ({
  Platform: platform,
  Keyboard: { dismiss() {} },
  StyleSheet: { create: styles => styles },
  Modal: props => { modal = props; return props.children; },
  ScrollView: container, View: container, Text: container, Pressable: () => null, ActivityIndicator: () => null,
  TouchableOpacity: props => { buttons.push(props); return props.children; },
  useColorScheme: () => 'light',
}));
mock.module('@expo/vector-icons', () => ({ Ionicons: () => null }));

const { AppAlert } = await import('../src/components/common/AppAlert');

function renderAlert(options = {}, os = 'android') {
  platform.OS = os;
  buttons = [];
  const calls = [];
  const text = renderToStaticMarkup(React.createElement(AppAlert, {
    icon: 'time-outline', title: 'That time has passed', message: 'Choose a future date.',
    onClose: () => calls.push('close'),
    onConfirm: () => calls.push('confirm'),
    onCancel: () => calls.push('cancel'),
    ...options,
  }));
  return { calls, text };
}

test('a single action closes and confirms only once', () => {
  const { calls, text } = renderAlert();
  expect(text).toContain('Got it');
  expect(buttons).toHaveLength(1);
  buttons[0].onPress();
  buttons[0].onPress();
  expect(calls).toEqual(['close', 'confirm']);
});

test('Android Back and Cancel never confirm a destructive action', () => {
  for (const dismiss of [() => modal.onRequestClose(), () => buttons[1].onPress()]) {
    const { calls, text } = renderAlert({ destructive: true, confirmLabel: 'Delete account', cancelLabel: 'Cancel' });
    expect(text).toContain('Delete account');
    expect(buttons).toHaveLength(2);
    dismiss();
    expect(calls).toEqual(['close', 'cancel']);
  }
});

test('iOS waits for dismissal before opening the date picker', () => {
  const { calls, text } = renderAlert({ confirmLabel: 'Change date & time' }, 'ios');
  expect(text).toContain('Change date &amp; time');
  buttons[0].onPress();
  expect(calls).toEqual([]);
  modal.onDismiss();
  expect(calls).toEqual(['close', 'confirm']);
  platform.OS = 'android';
});
