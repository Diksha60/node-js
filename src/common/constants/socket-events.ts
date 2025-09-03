import { ConversationType } from 'src/conversations/entities/conversation.entity';
import {
  MessageStatus,
  MessageTypes,
  RepliedMessage,
} from 'src/messages/entities/message.entity';

export enum SocketEvents {
  STATUS_UPDATE = 'statusUpdate',
  ERROR = 'error',
  WARNING = 'warning',
  LOG_MESSAGE = 'logMessage',
  CONVERSATION_INFO = 'conversationInfo',
  MESSAGE = 'message',
}

export enum LogMessageTypes {
  ADD_PARTICIPANTS = 'addParticipants',
  LEAVE_CONVERSATION = 'leaveConversation',
  REMOVE_PARTICIPANT = 'removeParticipant',
  RENAME_CONVERSATION = 'renameConversation',
}

export interface SocketPayloads {
  [SocketEvents.ERROR]: {
    data: {};
  };
  [SocketEvents.LOG_MESSAGE]: {
    conversationId: string;
    createdAt: string;
    group: boolean;
    message: string;
    messageType: MessageTypes;
    new: boolean;
    userId: string;
    name: string;
    participants: string[];
    createdBy: string;
    logMessageType: LogMessageTypes;
    changedParticipants: string[];
    conversationType: ConversationType;
    // messageStatus: MessageStatus;
  };
  [SocketEvents.WARNING]: {
    message: string;
  };
  [SocketEvents.STATUS_UPDATE]: {
    conversationId: string;
    group: boolean;
    messageId?: string;
    messageStatus: MessageStatus;
    seenBy?: string[];
  };
  [SocketEvents.CONVERSATION_INFO]: {
    data: any;
  };
  [SocketEvents.MESSAGE]: {
    messageId: string;
    message: string;
    media: string[];
    createdAt: any;
    new: boolean;
    group: boolean;
    conversationId: string;
    userId: string;
    participants: string[];
    messageType: MessageTypes;
    createdBy: string;
    conversationType: ConversationType;
    repliedMessage?: {
      _id: string;
      content: string;
      messageType: Exclude<MessageTypes, MessageTypes.LOG>;
      repliedBy: string;
      repliedTo: string;
      media: string[];
    };
    name: string | null;
  };
}
