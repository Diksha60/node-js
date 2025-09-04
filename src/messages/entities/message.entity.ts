import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types, Document } from 'mongoose';

export enum MessageStatus {
  SENT = 'sent',
  DELIVERED = 'delivered',
  SEEN = 'seen',
}

export enum MessageTypes {
  LOG = 'log',
  TEXT = 'text',
  MEDIA = 'media',
}

export interface RepliedMessage {
  _id: Types.ObjectId;
  content: string;
  media: string[];
  messageType: Exclude<MessageTypes, MessageTypes.LOG>;
  repliedTo: Types.ObjectId;
  repliedBy: Types.ObjectId;
}
export type MessageDocument = Message &
  Document<Types.ObjectId> & {
    createdAt: Date;
    updatedAt: Date;
  };
@Schema({ timestamps: true })
export class Message {
  @Prop({ type: Types.ObjectId, ref: 'Conversation', required: true })
  conversation: Types.ObjectId;

  //TODO: User to conversationParticipant
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  sender: Types.ObjectId;

  @Prop({ required: false })
  content: string;

  @Prop({ required: false })
  media: string[];

  @Prop({ required: true, enum: MessageStatus })
  messageStatus: MessageStatus;

  @Prop({})
  seenBy: string[];

  @Prop({ default: MessageTypes.TEXT })
  messageType: MessageTypes;

  @Prop({ type: Object, required: false })
  repliedMessage: RepliedMessage;

  @Prop({ required: false })
  tick?: boolean;
}

export const MessageSchema = SchemaFactory.createForClass(Message);
