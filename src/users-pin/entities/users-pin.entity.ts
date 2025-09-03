import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type UserPinDocument = UserPin & Document<Types.ObjectId>;

@Schema()
export class UserPin {
  @Prop({
    type: Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  })
  user: Types.ObjectId;

  @Prop({
    type: [{ type: Types.ObjectId, ref: 'Conversation' }],
  })
  conversations: [Types.ObjectId];
}

export const UserPinSchema = SchemaFactory.createForClass(UserPin);
