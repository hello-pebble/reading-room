package kr.readingroom.app.neighbor.dto;

/**
 * 이웃집 방문 화면. occupied는 아래 칸에 확인 전 추천이 있는지(있으면 더 꽂을 수 없다).
 * book은 그 추천을 내가 꽂았을 때(mine)만 내려가고, 다른 사람이 꽂은 책은 알려 주지 않는다.
 * books: 집 주인이 읽은(완독한) 책, 최근에 다 읽은 것부터 28권까지(결정 #115).
 * friend: 집 주인과 친구인지. 친구가 아니면 들어가 보기·친구 요청만 되고 추천은 안 된다 (결정 #113).
 */
public record HouseResponse(String publicId, String nickname, boolean occupied, boolean mine, RecommendedBook book, boolean friend, java.util.List<ShelfBook> books) {}
