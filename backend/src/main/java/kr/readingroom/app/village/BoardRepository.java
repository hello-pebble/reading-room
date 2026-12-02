package kr.readingroom.app.village;

import org.jooq.DSLContext;
import org.jooq.Record;
import org.jooq.Result;
import org.springframework.stereotype.Repository;

/** SQL 실행만 담당한다. 상태 계산·3일 보관 같은 규칙은 서비스에서 한다. */
@Repository
public class BoardRepository {
    private final DSLContext dsl;

    public BoardRepository(DSLContext dsl) {
        this.dsl = dsl;
    }

    /** 마을 게시판의 방: 내가 만들었거나 참여 중(나가지 않은)인 방 + 아직 끝나지 않은 다른 사람의 방(결정 #97, 들어가려면 초대 코드). 참여 인원은 나가지 않은 사람만 센다. */
    public Result<Record> findVisible(long userId, String now) {
        return dsl.fetch(kr.readingroom.app.room.RoomRepository.VIEW   // 방 한 줄의 열은 공유방 응답과 같다
                + "where r.created_by = ? or (me.user_id is not null and me.left_at is null) "
                + "or (r.closed_at is null and r.close_at > ?::timestamptz) "
                + "order by r.open_at desc, r.id desc", userId, userId, now);
    }
}
