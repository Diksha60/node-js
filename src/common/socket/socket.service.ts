import { Injectable } from '@nestjs/common';
import { Socket } from 'socket.io';
import { SocketStore } from 'src/common/socket/socket.store';
import { SocketEvents, SocketPayloads } from '../constants/socket-events';

interface UserDetail {
  userId: string;
}
interface Participant {
  userDetail: UserDetail[];
}

@Injectable()
export class SocketService {
  constructor(private readonly socketStore: SocketStore) {}

  emitToFilteredSocket<T extends SocketEvents>(
    eventName: T,
    participants: Participant[],
    userId: string,
    message: SocketPayloads[T],
  ) {
    const filteredParticipants = this.filterSelf(participants, userId);
    return this.emitToSocket(eventName, filteredParticipants, message);
  }
  // remove pachi use this
  emitToSocket<T extends SocketEvents>(
    eventName: T,
    participants: Participant[],
    message: SocketPayloads[T],
  ) {
    const sockets = this.getSockets(participants);
    this.emitToUsers(eventName, sockets, message);
    return sockets.length;
  }

  private emitToUsers<T extends SocketEvents>(
    eventName: T,
    sockets: Socket[],
    sendMessage: SocketPayloads[T],
  ) {
    sockets.forEach((socket) => {
      if (socket) socket.emit(eventName, sendMessage);
    });
  }

  private getSockets(participants: Participant[]): Socket[] {
    return participants
      .map((p) => this.socketStore.getFromUser(p.userDetail[0]?.userId))
      .filter((socket): socket is Socket => socket !== undefined);
  }

  private filterSelf(participants: Participant[], userId: string) {
    return participants.filter(
      (participant) =>
        ![userId, undefined].includes(participant.userDetail[0].userId),
    );
  }
}
