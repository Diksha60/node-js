[
  {
    $match: { lastMessage: { $ne: undefined } },
  },
  {
    $lookup: {
      from: 'conversationparticipants',
      localField: 'participants',
      foreignField: '_id',
      as: 'participantDetails',
    },
  },
  { $unwind: '$participantDetails' },
  {
    $lookup: {
      from: 'users',
      localField: 'participantDetails.user',
      foreignField: '_id',
      as: 'participantDetails.userInfo',
    },
  },
  { $unwind: '$participantDetails.userInfo' },
  {
    $lookup: {
      from: 'users',
      localField: 'createdBy',
      foreignField: '_id',
      as: 'createdBy',
    },
  },
  { $unwind: '$createdBy' },
  {
    $lookup: {
      from: 'messages',
      localField: '_id',
      foreignField: 'conversation',
      as: 'messages',
    },
  },
  {
    $group: {
      _id: '$_id',
      doc: { $first: '$$ROOT' },
      participants: {
        $push: {
          participantId: '$participantDetails._id',
          userId: '$participantDetails.userInfo.userId',
          userInfo: '$participantDetails.userInfo',
        },
      },
    },
  },
  {
    $replaceRoot: {
      newRoot: {
        $mergeObjects: ['$doc', { participants: '$participants' }],
      },
    },
  },
  {
    $match: { 'participants.userId': user },
  },
  {
    // Find latest "seen" timestamp for user '2'
    $addFields: {
      lastSeenDate: {
        $getField: {
          field: 'createdAt',
          input: {
            $first: {
              $filter: {
                input: '$messages',
                as: 'm',
                cond: { $in: [user, '$$m.seenBy'] },
              },
            },
          },
        },
      },
    },
  },
  {
    $addFields: {
      otherParticipants: {
        $filter: {
          input: '$participants',
          as: 'p',
          cond: { $ne: ['$$p.userId', user] },
        },
      },
      unreadCount: {
        $size: {
          $filter: {
            input: '$messages',
            as: 'msg',
            cond: {
              $and: [
                { $not: { $in: [user, '$$msg.seenBy'] } },
                {
                  $gt: ['$$msg.createdAt', '$lastSeenDate'],
                },
              ],
            },
          },
        },
      },
    },
  },
  {
    $project: {
      userId: '$participants.userId',
      name: 1,
      lastMessage: -1,
      updatedAt: -1,
      unreadCount: 1,
      createdBy: '$createdBy.userId',
      conversationType: '$conversationType',
      group: {
        $cond: {
          if: { $eq: ['$conversationType', ConversationType.GROUP] },
          then: true,
          else: false,
        },
      },
    },
  },
  { $sort: { updatedAt: -1 } },
];
const arr = [
  {
    conversationId: '123',
    group: false,
    messageId: '1',
    messageStatus: 'seen',
    seenBy: ['2'],
  },
  {
    conversationId: '123',
    group: false,
    messageId: '1',
    messageStatus: 'seen',
    seenBy: ['1'],
  },
  {
    conversationId: '123',
    group: false,
    messageId: '1',
    messageStatus: 'seen',
    seenBy: [],
  },
];
const currentSeenBy = ['2'];
console.log('initial', arr);
arr.forEach((data, index) => {
  if (data.seenBy.some((dss) => currentSeenBy.includes(dss))) {
    const oldSeenBy = data.seenBy;
    const oldSeenByIndex = oldSeenBy.filter(
      (sb) => !currentSeenBy.includes(sb),
    );
    console.log('oldSeenByIndex', oldSeenByIndex);
    arr[index].seenBy = oldSeenByIndex;
  }
});
console.log('final', arr);
