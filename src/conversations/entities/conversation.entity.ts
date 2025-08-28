import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type ChatDocument = Conversation & Document<Types.ObjectId>;

export enum ConversationType {
  GROUP = 'group',
  PRIVATE = 'private',
  NOTE = 'note',
}

@Schema({ timestamps: true })
export class Conversation {
  @Prop({
    type: [
      { type: Types.ObjectId, ref: 'ConversationParticipant', required: true },
    ],
  })
  participants: [Types.ObjectId];

  @Prop()
  lastMessage: string;

  @Prop()
  name: string;

  // TODO: User conversationParticipant
  @Prop({ type: Types.ObjectId, ref: 'User' })
  createdBy: Types.ObjectId;

  @Prop({ default: ConversationType.PRIVATE })
  conversationType: ConversationType;
}

export const ConversationSchema = SchemaFactory.createForClass(Conversation);
