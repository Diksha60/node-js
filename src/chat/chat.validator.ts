import { Model } from 'mongoose';
import { notFoundCheck } from 'src/common/rules/not-found.rule';
import { isValidObjectId } from 'src/common/rules/valid-objectid.rule';
import { ChatDocument } from 'src/conversations/entities/conversation.entity';
import { UserDocument } from 'src/users/entities/user.entity';
import * as z from 'zod';

export const initializeChatSchema = z
  .object({
    userId: z.string('Invalid userId'),
  })
  .required();
export type InitializeChatDto = z.infer<typeof initializeChatSchema>;

export const createConversationSchema = z
  .object({
    participants: z
      .array(z.coerce.string())
      .nonempty('Participants cannot be empty')
      .refine((arr) => new Set(arr).size === arr.length, {
        message: 'Participants must not contain duplicate values',
      }),
  })
  .required();
export type CreateConversationDto = z.infer<typeof createConversationSchema>;

export const sendMessageSchema = z.object({
  conversationId: isValidObjectId(),
  message: z.string(),
  media: z.array(z.string()).optional(),
  urls: z.array(z.string()).optional(),
  replyMessageId: isValidObjectId().optional(),
});
export type SendMessageDto = z.infer<typeof sendMessageSchema>;

export const seenMessageSchema = z.object({
  conversationId: isValidObjectId(),
});
export type seenMessageDto = z.infer<typeof seenMessageSchema>;

export const addParticipantsSchema = z.object({
  participants: z.array(z.coerce.string()),
  conversationId: isValidObjectId(),
});
export type addParticipantsDto = z.infer<typeof addParticipantsSchema>;

export const leaveConversationSchema = z.object({
  userId: z.string(),
  conversationId: isValidObjectId(),
});
export type leaveConversationDto = z.infer<typeof leaveConversationSchema>;

export const removeParticipantSchema = z.object({
  participantId: z.string(),
  conversationId: isValidObjectId(),
});
export type removeParticipantDto = z.infer<typeof removeParticipantSchema>;

export const renameConversationSchema = z.object({
  name: z.string().min(1, 'Conversation name cannot be left empty'),
  conversationId: isValidObjectId(),
});
export type renameConversationDto = z.infer<typeof renameConversationSchema>;

export const tickNoteBodySchema = z.object({
  conversationId: isValidObjectId(),
  userId: z.string(),
});
export const tickNoteParamSchema = isValidObjectId();
export type tickNoteParamDto = z.infer<typeof tickNoteParamSchema>;
export type tickNoteBodyDto = z.infer<typeof tickNoteBodySchema>;
export type tickNoteDto = { messageId: tickNoteParamDto } & tickNoteBodyDto;
