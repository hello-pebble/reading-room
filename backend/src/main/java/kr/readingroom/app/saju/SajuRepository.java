package kr.readingroom.app.saju;

import java.time.Instant;
import java.util.Collection;
import java.util.Collections;
import org.jooq.DSLContext;
import org.jooq.Record;
import org.jooq.Result;
import org.springframework.stereotype.Repository;

/** SQL 실행만 담당한다. 기간과 값 검사는 SajuService에서 정한다. */
@Repository
public class SajuRepository {
    private final DSLContext dsl;

    public SajuRepository(DSLContext dsl) {
        this.dsl = dsl;
    }

    public Record find(long userId) {
        return dsl.fetchOne("select day_element, lacking_element from saju_result where user_id = ?", userId);
    }

    /** publicIds는 비어 있지 않아야 한다. SQL에 붙이는 것은 자리표(?)뿐이다 */
    public Result<Record> findByPublicIds(Collection<String> publicIds) {
        String marks = String.join(",", Collections.nCopies(publicIds.size(), "?::uuid"));
        return dsl.fetch("select u.public_id::text as public_id, s.day_element, s.lacking_element from saju_result s "
                + "join app_user u on u.id = s.user_id where u.public_id in (" + marks + ")", publicIds.toArray());
    }

    public void save(long userId, String dayElement, String lackingElement, Instant now) {
        dsl.execute("insert into saju_result(user_id, day_element, lacking_element, updated_at) values (?, ?, ?, ?::timestamptz) "
                + "on conflict (user_id) do update set day_element = excluded.day_element, lacking_element = excluded.lacking_element, "
                + "updated_at = excluded.updated_at", userId, dayElement, lackingElement, now.toString());
    }
}
