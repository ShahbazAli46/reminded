import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { activityWindow, buildActivity } from '../utils/activity';
import { LocalDatabase } from './localDatabase';

type ReadState = { key: string; seen: Record<string, number> };

export function useActivityFeed() {
  const { currentUser, tasks, pendingRequests, chatMessages, activeTaskId, currentScreen } = useAppStore();
  const key = currentUser ? 'user:' + currentUser.id + ':activity_read_v1' : '';
  const [state, setState] = useState<ReadState>();
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (!key) { setState(undefined); return; }
    let cancelled = false;
    LocalDatabase.getItem(key).then(raw => {
      if (!cancelled) setState({ key, seen: JSON.parse(raw || '{}') });
    }).catch(() => { if (!cancelled) setState({ key, seen: {} }); });
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [key]);

  useEffect(() => {
    if (state && state.key === key) {
      LocalDatabase.setItem(key, JSON.stringify(state.seen)).catch(error => console.warn('Activity read state not saved', error));
    }
  }, [state, key]);

  const items = useMemo(() => state?.key === key
    ? buildActivity(tasks, chatMessages, pendingRequests, currentUser?.phoneNumber, state.seen, now)
    : [], [tasks, chatMessages, pendingRequests, currentUser?.phoneNumber, state, key, now]);

  const mark = (ids: string[]) => {
    if (!ids.length) return;
    setState(previous => {
      if (!previous || previous.key !== key) return previous;
      const at = Date.now();
      const seen = Object.fromEntries(Object.entries(previous.seen).filter(([, date]) => date >= at - activityWindow));
      for (const id of ids) seen[id] = at;
      return { key, seen };
    });
  };

  useEffect(() => {
    if (currentScreen === 'TaskDetail') {
      mark(items.filter(item => item.unread && item.taskId === activeTaskId).map(item => item.id));
    }
  }, [items, activeTaskId, currentScreen]);

  return { items, markRead: (id: string) => mark([id]), markAllRead: () => mark(items.filter(i => i.unread).map(i => i.id)) };
}

export const ActivityContext = createContext<ReturnType<typeof useActivityFeed>>({
  items: [], markRead: () => {}, markAllRead: () => {},
});
export const useActivity = () => useContext(ActivityContext);
