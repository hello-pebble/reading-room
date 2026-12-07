package kr.readingroom.app.neighbor;

import java.time.Instant;
import org.jooq.DSLContext;
import org.jooq.Record;
import org.springframework.stereotype.Repository;

/** SQL 실행만 담당한다. 책 자격·집 주인 확인 같은 규칙은 NeighborService에서 한다. */
@Repository
public class NeighborRepository {
    private static final String COLS = "r.id, r.to_user, r.from_user, u.nickname as from_nickname, r.isbn, r.title, r.author, r.cover_url, r.message, r.created_at, r.confirmed_at ";
    private final DSLContext dsl;

    public NeighborRepository(DSLContext dsl) {
        this.dsl = dsl;
    }

    /** 공개 번호(UUID)로 집 주인을 찾는다 (결정 #69) */
    public Record findHouse(java.util.UUID publicId) {
        return dsl.fetchOne("select id, public_id::text as public_id, nickname from app_user where public_id = ?::uuid and status = 'ACTIVE'", publicId.toString());
    }

    /** 무작위 이웃: 닉네임을 정한 다른 사람 중 나와 내 친구를 뺀 limit명.
     *  ponytail: order by random()은 사용자 전체를 훑는다. 사용자가 수만 명이 되면 표본(tablesample)이나 미리 섞어 둔 목록으로 바꾼다 */
    public org.jooq.Result<Record> random(long userId, int limit) {
        return dsl.fetch("select public_id::text as public_id, nickname, avatar::text as avatar from app_user u "
                + "where u.status = 'ACTIVE' and u.nickname_chosen_at is not null and u.id <> ? "
                + "and not exists (select 1 from friendship f where f.status = 'ACCEPTED' and f.user_lo = least(u.id, ?) and f.user_hi = greatest(u.id, ?)) "
                + "order by random() limit ?", userId, userId, userId, limit);
    }

    /** 집 주인의 읽은 책: 완독한 책을 최근에 다 읽은 것부터 (이웃집 책장 구경, 결정 #115) */
    public org.jooq.Result<Record> finishedBooks(long ownerId, int limit) {
        return dsl.fetch("select title, author, cover_url, isbn, finished_at from book where user_id = ? and status = 'DONE' "
                + "order by finished_at desc nulls last, id desc limit ?", ownerId, limit);
    }

    /** 내 책(소유 확인)의 추천에 복사할 정보와 상태 */
    public Record findOwnedBook(long bookId, long userId) {
        return dsl.fetchOne("select isbn, title, author, cover_url, status from book where id = ? and user_id = ?", bookId, userId);
    }

    /** 집마다 미확인 추천은 한 권(부분 유니크 인덱스). 이미 차 있으면 아무것도 넣지 않고 null. 넣었으면 id */
    public Long insert(long toUser, long fromUser, String isbn, String title, String author, String coverUrl, String message, Instant now) {
        Record r = dsl.fetchOne("insert into neighbor_recommendation(to_user, from_user, isbn, title, author, cover_url, message, created_at) "
                + "values (?, ?, ?, ?, ?, ?, ?, ?::timestamptz) on conflict (to_user) where confirmed_at is null do nothing returning id",
                toUser, fromUser, isbn, title, author, coverUrl, message, now.toString());
        return r == null ? null : r.get("id", Long.class);
    }

    /** 그 집의 확인 전 추천. 없으면 null */
    public Record findOpen(long toUser) {
        return dsl.fetchOne("select " + COLS + "from neighbor_recommendation r join app_user u on u.id = r.from_user where r.to_user = ? and r.confirmed_at is null", toUser);
    }

    /** 집 주인이 확인: 행은 남기고 confirmed_at만 기록한다. 확인할 추천이 없으면 0 */
    public int confirm(long toUser, Instant now) {
        return dsl.execute("update neighbor_recommendation set confirmed_at = ?::timestamptz where to_user = ? and confirmed_at is null", now.toString(), toUser);
    }
}
