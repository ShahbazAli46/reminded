import React from 'react';
import { useAppStore } from '../store/useAppStore';
import { AppAlert } from '../components/common/AppAlert';

export const BlockConfirmationModal: React.FC = () => {
  const { showBlockModal, closeBlockModal } = useAppStore();

  if (!showBlockModal) return null;
  return (
    <AppAlert
      icon="ban-outline"
      title="Blocked contacts"
      message="You haven’t blocked any contacts yet. Blocked senders will appear here so you can manage or unblock them anytime."
      confirmLabel="Close"
      onClose={closeBlockModal}
    />
  );
};
