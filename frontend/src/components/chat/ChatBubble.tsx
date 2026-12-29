import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/useTheme';
import { typography, radius, spacing, fontFamily } from '../../theme/tokens';
import { AudioPlayer } from '../common/AudioPlayer';
import { Avatar } from '../common/Avatar';
import { SwipeReply } from './SwipeReply';
import { ChatAttachmentView } from './ChatAttachmentView';
import type { FileAttachmentMeta } from '../../services/chatAttachment';
import type { ReplyQuote } from '../../utils/chatReply';

export interface ChatMessage {
  replyTo?: ReplyQuote;
  attachment?: FileAttachmentMeta;
  createdAt?: string;
  id: string;
  senderId: string;
  senderInitials: string;
  isMe: boolean;
  type: 'text' | 'voice' | 'image' | 'system';
  content?: string;
  voiceDuration?: string;
  imageUrl?: string;
  timestamp: string;
  status?: 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
  onRetry?: () => void;
  onImagePress?: () => void;
}

interface ChatBubbleProps {
  message: ChatMessage;
  taskId: string;
  accountId?: number | null;
  onReply?: (message: ChatMessage) => void;
  onQuotePress?: (id: string) => void;
  onOpenImage?: (uri: string) => void;
  quoteAuthor?: string;
  highlighted?: boolean;
}

export const ChatBubble: React.FC<ChatBubbleProps> = ({ message, taskId, accountId = null, onReply, onQuotePress, onOpenImage, quoteAuthor, highlighted }) => {
  const { colors, isDark } = useTheme();
  const accent = colors.primary;
  const meta = colors.textSecondary;
  const sentBackground = accent + (isDark ? '24' : '16');
  const highlightOpacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!highlighted) return;
    highlightOpacity.setValue(0);
    const anim = Animated.sequence([
      Animated.timing(highlightOpacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.delay(450),
      Animated.timing(highlightOpacity, { toValue: 0, duration: 550, useNativeDriver: true }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [highlighted, highlightOpacity]);
  const highlightLayer = (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.highlightOverlay,
        {
          backgroundColor: accent + '22',
          opacity: highlightOpacity,
        },
      ]}
    />
  );
  const quote = message.replyTo && <TouchableOpacity disabled={!onQuotePress} onPress={() => onQuotePress?.(message.replyTo!.id)}
    accessibilityRole={onQuotePress ? 'button' : undefined} accessibilityLabel={`Quoted message from ${quoteAuthor || 'Contact'}. ${message.replyTo.preview}`}
    style={[styles.quote, { borderLeftColor: accent, backgroundColor: colors.bgCardSubtle }]}>
    <Text numberOfLines={1} style={[styles.quoteAuthor, { color: accent }]}>{quoteAuthor || 'Contact'}</Text>
    <Text numberOfLines={2} style={[styles.quotePreview, { color: meta }]}>{message.replyTo.preview}</Text>
  </TouchableOpacity>;
  const replyButton = !!onReply && <TouchableOpacity onPress={() => onReply(message)} accessibilityRole="button"
    accessibilityLabel="Reply to message" hitSlop={8} style={styles.replyButton}>
    <Ionicons name="arrow-undo-outline" size={14} color={meta} />
  </TouchableOpacity>;
  if (message.type === 'system') {
    return (
      <View style={styles.systemContainer}>
        <Text style={[styles.systemText, { color: meta }]}>{message.content}</Text>
      </View>
    );
  }

  if (message.isMe) {
    const isFailed = message.status === 'failed';
    const isSending = message.status === 'sending';

    return (
      <View style={styles.rowContainer}>
        {highlightLayer}
        <SwipeReply onReply={onReply ? () => onReply(message) : undefined}><View style={styles.sentWrapper}>
          <View
            style={[
              styles.sentBubble,
              { backgroundColor: isFailed ? colors.bgCard : isSending ? colors.bgSubtle : sentBackground },
            ]}
          >
          {quote}
          {message.attachment ? (
            <ChatAttachmentView account={accountId} taskId={taskId} meta={message.attachment} onOpenImage={onOpenImage} />
          ) : (
            <>
              {message.type === 'text' && (
                <Text style={[styles.messageText, { color: colors.textPrimary }]}>{message.content}</Text>
              )}

              {message.type === 'voice' && (
                <View style={{ marginVertical: spacing.xs, width: 220 }}>
                  <AudioPlayer
                    embedded
                    color={accent}
                    audioUrl={message.content || ''} 
                    durationText={message.voiceDuration || 'Voice Note'} 
                    voiceTaskId={taskId}
                    accountId={accountId}
                  />
                </View>
              )}

              {message.type === 'image' && (
                <TouchableOpacity
                  onPress={message.onImagePress}
                  activeOpacity={0.9}
                  accessibilityRole="button"
                  accessibilityLabel="View image"
                >
                  <View style={[styles.imagePlaceholder, { backgroundColor: colors.borderDefault }]}>
                    <Ionicons name="image-outline" size={32} color={meta} />
                  </View>
                </TouchableOpacity>
              )}
            </>
          )}

          <View style={styles.statusFooter}>
            {replyButton}
            {isFailed ? (
              <TouchableOpacity
                onPress={message.onRetry}
                style={styles.failedRow}
                accessibilityRole="button"
                accessibilityLabel="Retry sending message"
              >
                <Ionicons
                  name="alert-circle"
                  size={12}
                  color={colors.textError}
                  style={styles.failedIcon}
                />
                <Text style={[styles.failedText, { color: colors.textError }]}>Not sent · tap to retry</Text>
              </TouchableOpacity>
            ) : isSending ? (
              <View style={styles.timeCheckRow}>
                <Ionicons
                  name="time-outline"
                  size={12}
                  color={meta}
                  style={styles.sendingIcon}
                />
                <Text style={[styles.statusText, { color: meta }]}>Sending...</Text>
              </View>
            ) : (
              <View style={styles.timeCheckRow}>
                <Text style={[styles.statusText, { color: meta }]}>{message.timestamp}</Text>
                <Ionicons
                  accessibilityLabel={message.status === 'read' ? 'Read' : message.status === 'delivered' ? 'Delivered' : 'Sent'}
                  name={
                    message.status === 'read' || message.status === 'delivered'
                      ? 'checkmark-done'
                      : 'checkmark'
                  }
                  size={12}
                  color={message.status === 'read' ? accent : meta}
                  style={styles.checkIcon}
                />
              </View>
            )}
          </View>
        </View>
      </View></SwipeReply>
      </View>
    );
  }

  // Received message
  return (
    <View style={styles.rowContainer}>
      {highlightLayer}
      <SwipeReply onReply={onReply ? () => onReply(message) : undefined}><View style={styles.receivedWrapper}>
        <Avatar initials={message.senderInitials} size={32} />
        <View style={styles.receivedContentWrapper}>
          <View style={[styles.receivedBubble, { backgroundColor: colors.bgCard, borderColor: colors.borderDefault }]}>
          {quote}
          {message.attachment ? (
            <ChatAttachmentView account={accountId} taskId={taskId} meta={message.attachment} onOpenImage={onOpenImage} />
          ) : (
            <>
              {message.type === 'text' && (
                <Text style={[styles.messageText, { color: colors.textPrimary }]}>{message.content}</Text>
              )}

              {message.type === 'voice' && (
                <View style={{ marginVertical: spacing.xs, width: 220 }}>
                  <AudioPlayer
                    embedded
                    color={accent}
                    audioUrl={message.content || ''} 
                    durationText={message.voiceDuration || 'Voice Note'} 
                    voiceTaskId={taskId}
                    accountId={accountId}
                  />
                </View>
              )}

              {message.type === 'image' && (
                <TouchableOpacity
                  onPress={message.onImagePress}
                  activeOpacity={0.9}
                  accessibilityRole="button"
                  accessibilityLabel="View image"
                >
                  <View style={[styles.imagePlaceholder, { backgroundColor: colors.borderDefault }]}>
                    <Ionicons name="image-outline" size={32} color={meta} />
                  </View>
                </TouchableOpacity>
              )}
            </>
          )}
        </View>
        <View style={styles.receivedFooter}><Text style={[styles.receivedTimestamp, { color: meta }]}>{message.timestamp}</Text>{replyButton}</View>
      </View>
    </View></SwipeReply>
    </View>
  );
};

const styles = StyleSheet.create({
  quote: { borderLeftWidth: 3, borderRadius: 6, paddingHorizontal: 9, paddingVertical: 6, marginBottom: 7, minWidth: 110 },
  quoteAuthor: { fontFamily: fontFamily.semiBold, fontSize: 12, lineHeight: 17 },
  quotePreview: { fontSize: 12, lineHeight: 17 },
  replyButton: { paddingHorizontal: 6, paddingVertical: 4 },
  rowContainer: {
    width: '100%',
    position: 'relative',
  },
  highlightOverlay: {
    position: 'absolute',
    top: -2,
    bottom: -2,
    left: -spacing.lg,
    right: -spacing.lg,
  },
  receivedFooter: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  systemContainer: {
    alignItems: 'center',
    marginVertical: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  systemText: {
    ...typography.subtext,
    textAlign: 'center',
  },
  sentWrapper: {
    alignItems: 'flex-end',
    marginVertical: spacing.xs,
  },
  sentBubble: {
    borderRadius: 14,
    borderBottomRightRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 9,
    maxWidth: '80%',
  },
  messageText: {
    fontFamily: fontFamily.medium,
    fontSize: 16,
    lineHeight: 23,
  },
  receivedWrapper: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginVertical: spacing.xs,
  },
  receivedContentWrapper: {
    marginLeft: spacing.sm,
    maxWidth: '80%',
  },
  receivedBubble: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    borderBottomLeftRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  receivedTimestamp: {
    ...typography.caption,
    marginTop: 4,
  },
  statusFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    marginTop: 4,
  },
  timeCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusText: {
    ...typography.caption,
  },
  checkIcon: {
    marginLeft: 4,
  },
  sendingIcon: {
    marginRight: 4,
  },
  failedRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  failedIcon: {
    marginRight: 4,
  },
  failedText: {
    ...typography.caption,
    fontFamily: fontFamily.semiBold,
  },
  imagePlaceholder: {
    width: 180,
    height: 140,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
