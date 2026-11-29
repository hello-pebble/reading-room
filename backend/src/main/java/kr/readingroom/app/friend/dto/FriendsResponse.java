package kr.readingroom.app.friend.dto;

import java.util.List;

/** GET /friends: 친구(친구가 된 순), 받은 요청, 보낸 요청(오래된 순)을 한 번에 */
public record FriendsResponse(List<FriendResponse> friends, List<FriendRequestView> received, List<FriendRequestView> sent) {}
