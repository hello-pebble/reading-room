package kr.readingroom.app;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;

/** 이웃집 책 추천: 읽는 중·완독 책만, 집마다 확인 전 한 권, 집 주인만 확인 (기준 시각 2026-11-17T03:00:00Z) */
class NeighborTest extends ApiTestBase {
    long book(long uid, String title, String status) {
        return dsl.fetchOne("insert into book(user_id, isbn, title, author, cover_url, total_pages, current_page, status, rating, one_line_review) "
                + "values (?, '9788937460449', ?, '헤세', 'https://img/c.jpg', 200, 50, ?, 5, '인생 책') returning id", uid, title, status).get("id", Long.class);
    }

    /** 닉네임으로 그 사람의 공개 번호(UUID)를 찾는다. 없는 이름은 존재하지 않는 번호를 돌려준다. (이웃집 주소는 닉네임이 아니라 공개 번호, 결정 #69) */
    String pid(String nickname) {
        var r = dsl.fetchOne("select public_id::text as p from app_user where nickname = ? limit 1", nickname);
        return r == null ? "00000000-0000-4000-8000-000000000000" : r.get("p", String.class);
    }

    String house(String nickname) { return "/neighbors/" + pid(nickname) + "/recommendation"; }

    private final List<Long> made = new ArrayList<>();

    /** 이 클래스의 사람들은 서로 친구로 시작하고, 친구가 아닌 사람은 stranger()로 만든다(방문·추천은 누구나 된다, 결정 #114). */
    @Override
    protected long newUser(String label) throws Exception {
        long u = stranger(label);
        for (long o : made) friend(u, o);
        made.add(u);
        return u;
    }

    long stranger(String label) throws Exception {
        return super.newUser(label);
    }

    void friend(long x, long y) {
        dsl.execute("insert into friendship(user_lo, user_hi, requester, status, requested_at, accepted_at) values (?, ?, ?, 'ACCEPTED', now(), now())",
                Math.min(x, y), Math.max(x, y), x);
    }

    @Test
    void anyoneCanVisitAndRecommendEvenIfNotFriends() throws Exception {
        long a = newUser("alice"), s = stranger("sam");
        long bk = book(a, "데미안", "DONE");
        // 친구가 아니어도 집에 들어가고 책을 추천한다 (결정 #114). friend로 친구인지만 알려 준다
        mvc.perform(GET(a, "/neighbors/" + pid("sam"))).andExpect(status().isOk()).andExpect(jsonPath("$.friend").value(false))
                .andExpect(jsonPath("$.nickname").value("sam"));
        mvc.perform(POST(a, house("sam"), Map.of("bookId", bk))).andExpect(status().isCreated());
        mvc.perform(GET(s, "/me/recommendation")).andExpect(status().isOk()).andExpect(jsonPath("$.fromNickname").value("alice"));
        mvc.perform(GET(a, "/neighbors/00000000-0000-4000-8000-000000000000")).andExpect(status().isNotFound());    // 없는 번호는 그대로 404
        mvc.perform(GET(a, "/neighbors/" + pid("alice"))).andExpect(status().isBadRequest());                       // 내 집은 그대로 400
        mvc.perform(POST(a, house("alice"), Map.of("bookId", bk))).andExpect(status().isBadRequest());
    }

    @Test
    void houseShowsTheOwnersFinishedBooksNewestFirst() throws Exception {
        long a = newUser("alice"), s = stranger("sam");
        book(s, "읽는 중", "READING");
        book(s, "포기", "DROPPED");
        book(s, "나중에", "LATER");
        long old = book(s, "데미안", "DONE"), recent = book(s, "모순", "DONE");
        dsl.execute("update book set finished_at = '2026-11-01T00:00:00Z', author = '헤세', cover_url = 'https://img/d.jpg' where id = ?", old);
        dsl.execute("update book set finished_at = '2026-11-10T00:00:00Z', one_line_review = '좋았다', rating = 5 where id = ?", recent);
        var house = body(mvc.perform(GET(a, "/neighbors/" + pid("sam"))).andExpect(status().isOk()).andReturn());
        var books = house.get("books");
        assertThat(books).hasSize(2);   // 읽은(완독한) 책만
        assertThat(books.get(0).get("title").asText()).isEqualTo("모순");   // 최근에 다 읽은 책부터
        assertThat(books.get(1).get("author").asText()).isEqualTo("헤세");
        assertThat(books.get(1).get("coverUrl").asText()).isEqualTo("https://img/d.jpg");
        assertThat(books.get(0).has("id")).isFalse();                       // 책 번호는 내보내지 않는다
        assertThat(books.get(0).has("oneLineReview")).isFalse();            // 한줄평·별점은 아직 보이지 않는다
        // 많이 읽었어도 최근 28권까지
        for (int i = 0; i < 30; i++) book(s, "책" + i, "DONE");
        assertThat(body(mvc.perform(GET(a, "/neighbors/" + pid("sam"))).andReturn()).get("books")).hasSize(28);
    }

    @Test
    void randomNeighborsAreOtherPeopleWhoAreNotMeOrMyFriends() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");   // 둘은 친구
        stranger("sam");
        stranger("tom");
        dsl.execute("update app_user set nickname_chosen_at = null where nickname = 'tom'");   // 닉네임을 아직 정하지 않은 사람은 빼고
        var list = body(mvc.perform(GET(a, "/neighbors/random?limit=8")).andExpect(status().isOk()).andReturn());
        assertThat(list).hasSize(1);
        assertThat(list.get(0).get("publicId").asText()).isEqualTo(pid("sam"));
        assertThat(list.get(0).get("nickname").asText()).isEqualTo("sam");
        assertThat(list.get(0).has("avatar")).isTrue();
        assertThat(list.get(0).has("id")).isFalse();   // 내부 id는 내보내지 않는다
        for (int i = 0; i < 12; i++) stranger("p" + i);
        assertThat(body(mvc.perform(GET(a, "/neighbors/random?limit=8")).andReturn())).hasSize(8);
        assertThat(body(mvc.perform(GET(a, "/neighbors/random?limit=99")).andReturn())).hasSize(8);   // 집은 8채
    }

    @Test
    void deletingAFriendKeepsTheBookAlreadyGiven() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        long bk = book(a, "데미안", "DONE");
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", bk))).andExpect(status().isCreated());
        mvc.perform(DELETE(b, "/friends/" + pid("alice"))).andExpect(status().isNoContent());
        mvc.perform(GET(a, "/neighbors/" + pid("bobby"))).andExpect(jsonPath("$.friend").value(false));   // 친구가 아니게 된다
        mvc.perform(GET(b, "/me/recommendation")).andExpect(status().isOk()).andExpect(jsonPath("$.book.title").value("데미안"))
                .andExpect(jsonPath("$.fromNickname").value("alice"));                                                 // 이미 받은 추천은 남는다
        mvc.perform(POST(b, "/me/recommendation/confirm", Map.of())).andExpect(status().isNoContent());
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", bk))).andExpect(status().isCreated());                // 친구가 아니어도 칸이 비면 다시 추천한다 (결정 #114)
    }

    @Test
    void friendRequestAndRecommendAtOnceDoNotDeadlock() throws Exception {
        for (int round = 0; round < 6; round++) {
            long a = stranger("a" + round), b = stranger("b" + round);
            friend(a, b);
            long bk = book(a, "책" + round, "DONE");
            var pool = Executors.newFixedThreadPool(3);
            List<Callable<Integer>> calls = List.of(
                    () -> mvc.perform(POST(a, "/neighbors/" + publicId(b) + "/recommendation", Map.of("bookId", bk))).andReturn().getResponse().getStatus(),
                    () -> mvc.perform(POST(a, "/friends/requests", Map.of("publicId", publicId(b)))).andReturn().getResponse().getStatus(),
                    () -> mvc.perform(POST(b, "/friends/requests", Map.of("publicId", publicId(a)))).andReturn().getResponse().getStatus());
            List<Integer> st = new ArrayList<>();
            for (var f : pool.invokeAll(calls)) st.add(f.get());
            pool.shutdown();
            assertThat(st).containsExactly(201, 409, 409);
        }
    }

    @Test
    void recommendCarriesTheChosenMessage() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        long bk = book(a, "데미안", "DONE");
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", bk, "message", "가".repeat(2001)))).andExpect(status().isBadRequest());
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", bk, "message", "  새는 알에서 나온다  "))).andExpect(status().isCreated());
        mvc.perform(GET(b, "/me/recommendation")).andExpect(jsonPath("$.book.message").value("새는 알에서 나온다"));
        mvc.perform(GET(a, "/neighbors/" + pid("bobby"))).andExpect(jsonPath("$.book.message").value("새는 알에서 나온다"));
    }

    @Test
    void recommendCopiesOnlyBookInfoAndShowsTheSenderNickname() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        long bk = book(a, "데미안", "DONE");
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", bk))).andExpect(status().isCreated())
                .andExpect(jsonPath("$.book.title").value("데미안")).andExpect(jsonPath("$.book.author").value("헤세"))
                .andExpect(jsonPath("$.book.isbn").value("9788937460449")).andExpect(jsonPath("$.book.coverUrl").value("https://img/c.jpg"))
                .andExpect(jsonPath("$.createdAt").value("2026-11-17T03:00:00Z"))
                .andExpect(jsonPath("$.book.rating").doesNotExist()).andExpect(jsonPath("$.book.currentPage").doesNotExist())
                .andExpect(jsonPath("$.book.oneLineReview").doesNotExist()).andExpect(jsonPath("$.fromNickname").value("alice"));
        mvc.perform(GET(b, "/me/recommendation")).andExpect(status().isOk()).andExpect(jsonPath("$.book.title").value("데미안"))
                .andExpect(jsonPath("$.fromNickname").value("alice"))                     // 보낸 사람은 닉네임으로 밝힌다
                .andExpect(jsonPath("$.from").doesNotExist()).andExpect(jsonPath("$.fromUser").doesNotExist()).andExpect(jsonPath("$.fromHandle").doesNotExist());   // 핸들·id는 내려주지 않는다
        // 원본 책은 그대로
        var r = dsl.fetchOne("select status, current_page, rating from book where id = ?", bk);
        assertThat(r.get("status", String.class)).isEqualTo("DONE");
        assertThat(r.get("current_page", Integer.class)).isEqualTo(50);
        assertThat(dsl.fetchOne("select count(*) as n from book").get("n", Integer.class)).isEqualTo(1);       // 받는 사람 책장에 책이 생기지 않는다
    }

    @Test
    void onlyReadingOrFinishedBooksAndOnlyMyOwn() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        long reading = book(a, "읽는 중", "READING"), done = book(a, "완독", "DONE"), dropped = book(a, "포기", "DROPPED"), later = book(a, "나중에", "LATER");
        long bobs = book(b, "밥의 책", "DONE");
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", dropped))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BOOK_NOT_ELIGIBLE"));
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", later))).andExpect(status().isBadRequest());
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", bobs))).andExpect(status().isNotFound()).andExpect(jsonPath("$.error").value("BOOK_NOT_FOUND"));   // 남의 책
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", 9999))).andExpect(status().isNotFound());
        mvc.perform(GET(b, "/me/recommendation")).andExpect(status().isNoContent());                              // 실패한 시도는 아무것도 꽂지 않는다
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", reading))).andExpect(status().isCreated());          // 읽는 중
        mvc.perform(POST(b, house("alice"), Map.of("bookId", bobs))).andExpect(status().isCreated());             // 완독
        assertThat(done).isPositive();
    }

    @Test
    void eligibilityIsCheckedAgainAtTheMomentOfPutting() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        long bk = book(a, "데미안", "READING");
        dsl.execute("update book set status = 'DROPPED' where id = ?", bk);                                       // 그사이 포기했다
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", bk))).andExpect(status().isBadRequest());
        assertThat(dsl.fetchOne("select count(*) as n from neighbor_recommendation").get("n", Integer.class)).isZero();
    }

    @Test
    void oneUnconfirmedBookPerHouseAndOtherHousesAreSeparate() throws Exception {
        long a = newUser("alice"), b = newUser("bobby"), c = newUser("carol"), d = newUser("dave");
        long ba = book(a, "앨리스 책", "DONE"), bc = book(c, "캐롤 책", "DONE");
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", ba))).andExpect(status().isCreated());
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", ba))).andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("HOUSE_OCCUPIED"));   // 같은 사람도
        mvc.perform(POST(c, house("bobby"), Map.of("bookId", bc))).andExpect(status().isConflict());              // 다른 사람이 덮어쓰지 못한다
        mvc.perform(GET(b, "/me/recommendation")).andExpect(jsonPath("$.book.title").value("앨리스 책"));
        mvc.perform(POST(a, house("carol"), Map.of("bookId", ba))).andExpect(status().isCreated());               // 다른 집은 따로
        mvc.perform(POST(a, house("dave"), Map.of("bookId", ba))).andExpect(status().isCreated());                // 같은 책을 여러 집에도 가능
        assertThat(d).isPositive();
    }

    @Test
    void ownerConfirmEmptiesTheHouseSoItCanBeRecommendedAgain() throws Exception {
        long a = newUser("alice"), b = newUser("bobby"), c = newUser("carol");
        long ba = book(a, "앨리스 책", "DONE"), bc = book(c, "캐롤 책", "DONE");
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", ba))).andExpect(status().isCreated());
        mvc.perform(POST(a, "/me/recommendation/confirm", Map.of())).andExpect(status().isNotFound());           // 방문자는 확인할 수 없다 (자기 집에 도착한 게 없음)
        mvc.perform(GET(b, "/me/recommendation")).andExpect(status().isOk());                                    // 추천은 그대로
        clock.advance(java.time.Duration.ofHours(1));
        mvc.perform(POST(b, "/me/recommendation/confirm", Map.of())).andExpect(status().isNoContent());
        mvc.perform(GET(b, "/me/recommendation")).andExpect(status().isNoContent());
        mvc.perform(POST(b, "/me/recommendation/confirm", Map.of())).andExpect(status().isNotFound());           // 이미 확인함
        assertThat(dsl.fetchOne("select count(*) as n from book where user_id = ?", b).get("n", Integer.class)).isZero();   // 확인만으로 책이 담기지 않는다
        mvc.perform(POST(c, house("bobby"), Map.of("bookId", bc))).andExpect(status().isCreated());               // 칸이 비어 다시 추천
        mvc.perform(GET(b, "/me/recommendation")).andExpect(jsonPath("$.book.title").value("캐롤 책")).andExpect(jsonPath("$.fromNickname").value("carol"));   // 다시 꽂은 사람의 닉네임
        assertThat(dsl.fetchOne("select count(*) as n from neighbor_recommendation where to_user = ?", b).get("n", Integer.class)).isEqualTo(2);   // 확인한 행은 남는다
        assertThat(dsl.fetchOne("select confirmed_at from neighbor_recommendation where from_user = ?", a).get("confirmed_at")).isNotNull();
    }

    @Test
    void nicknameShownIsTheSendersCurrentOne() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        long bk = book(a, "데미안", "DONE");
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", bk))).andExpect(status().isCreated());
        dsl.execute("update app_user set nickname = '앨리' where id = ?", a);
        mvc.perform(GET(b, "/me/recommendation")).andExpect(jsonPath("$.fromNickname").value("앨리"));
    }

    @Test
    void visitShowsOccupiedButOnlyRevealsMyOwnBook() throws Exception {
        long a = newUser("alice"), b = newUser("bobby"), c = newUser("carol");
        long ba = book(a, "앨리스 책", "DONE");
        mvc.perform(GET(a, "/neighbors/" + pid("bobby"))).andExpect(status().isOk()).andExpect(jsonPath("$.publicId").value(pid("bobby"))).andExpect(jsonPath("$.handle").doesNotExist())
                .andExpect(jsonPath("$.nickname").value("bobby")).andExpect(jsonPath("$.occupied").value(false)).andExpect(jsonPath("$.mine").value(false))
                .andExpect(jsonPath("$.book").doesNotExist());
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", ba))).andExpect(status().isCreated());
        mvc.perform(GET(a, "/neighbors/" + pid("bobby"))).andExpect(jsonPath("$.occupied").value(true)).andExpect(jsonPath("$.mine").value(true))
                .andExpect(jsonPath("$.book.title").value("앨리스 책"));                                            // 내가 꽂은 책은 보인다
        mvc.perform(GET(c, "/neighbors/" + pid("bobby"))).andExpect(jsonPath("$.occupied").value(true)).andExpect(jsonPath("$.mine").value(false))
                .andExpect(jsonPath("$.book").doesNotExist());                                                    // 남이 꽂은 책은 숨긴다
        mvc.perform(GET(a, "/neighbors/" + pid("bobby").toUpperCase())).andExpect(status().isOk());              // 번호는 대소문자를 가리지 않는다
    }

    @Test
    void invalidRequests() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        long bk = book(a, "데미안", "DONE");
        mvc.perform(POST(a, house("nobody"), Map.of("bookId", bk))).andExpect(status().isNotFound()).andExpect(jsonPath("$.error").value("HOUSE_NOT_FOUND"));
        mvc.perform(GET(a, "/neighbors/" + pid("nobody"))).andExpect(status().isNotFound());                     // 없는 번호
        for (String malformed : new String[] {"nobody", "bobby", "123", "not-a-uuid", "1-1-1-1-1", "00000000-0000-4000-8000-00000000000g"})
            mvc.perform(GET(a, "/neighbors/" + malformed)).andExpect(status().isNotFound()).andExpect(jsonPath("$.error").value("HOUSE_NOT_FOUND"));   // 번호 모양이 아니어도 500이 아니라 404
        mvc.perform(POST(a, house("alice"), Map.of("bookId", bk))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("OWN_HOUSE"));
        mvc.perform(GET(a, "/neighbors/" + pid("alice"))).andExpect(status().isBadRequest());
        for (Object bad : new Object[]{"x", "5", 0, -1, 1.5})
            mvc.perform(POST(a, house("bobby"), Map.of("bookId", bad))).andExpect(status().isBadRequest());
        mvc.perform(POST(a, house("bobby"), Map.of())).andExpect(status().isBadRequest());
        mvc.perform(post(house("bobby")).header("X-User-Id", a).contentType("application/json").content("{")).andExpect(status().isBadRequest());
        mvc.perform(post(house("bobby")).contentType("application/json").content("{\"bookId\":1}")).andExpect(status().isUnauthorized());
        mvc.perform(get("/neighbors/" + pid("bobby"))).andExpect(status().isUnauthorized());
        mvc.perform(get("/me/recommendation")).andExpect(status().isUnauthorized());
        mvc.perform(post("/me/recommendation/confirm")).andExpect(status().isUnauthorized());
        assertThat(b).isPositive();
        assertThat(dsl.fetchOne("select count(*) as n from neighbor_recommendation").get("n", Integer.class)).isZero();
    }

    @Test
    void concurrentRecommendationsToOneHouseLetExactlyOneIn() throws Exception {
        long target = newUser("bobby");
        List<Long> senders = new ArrayList<>(), books = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            long u = newUser("sender" + i);
            senders.add(u);
            books.add(book(u, "책" + i, "DONE"));
        }
        var pool = Executors.newFixedThreadPool(8);
        List<Callable<Integer>> calls = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            long u = senders.get(i), bk = books.get(i);
            calls.add(() -> mvc.perform(POST(u, house("bobby"), Map.of("bookId", bk))).andReturn().getResponse().getStatus());
        }
        int created = 0, occupied = 0;
        for (var f : pool.invokeAll(calls)) {
            int st = f.get();
            if (st == 201) created++; else if (st == 409) occupied++;
        }
        pool.shutdown();
        assertThat(created).isEqualTo(1);
        assertThat(occupied).isEqualTo(7);
        assertThat(dsl.fetchOne("select count(*) as n from neighbor_recommendation where to_user = ? and confirmed_at is null", target).get("n", Integer.class)).isEqualTo(1);
    }

    // ---- 같은 규칙을 DB도 지킨다 ----

    void insert(long to, long from, String title, String at, String confirmed) {
        dsl.execute("insert into neighbor_recommendation(to_user, from_user, title, created_at, confirmed_at) values (?, ?, ?, ?::timestamptz, ?::timestamptz)", to, from, title, at, confirmed);
    }

    @Test
    void databaseEnforcesOneOpenPerHouseNoSelfAndNonBlankTitle() throws Exception {
        long a = newUser("alice"), b = newUser("bobby"), c = newUser("carol");
        String t = "2026-11-17T03:00:00Z";
        insert(b, a, "하나", t, null);
        assertThrows(Exception.class, () -> insert(b, c, "둘", t, null));                                         // 같은 집에 확인 전 두 권
        insert(c, a, "다른 집", t, null);
        insert(b, a, "확인된 옛 추천", t, "2026-11-17T04:00:00Z");                                                 // 확인된 행은 여러 개여도 된다
        insert(b, c, "확인된 또 하나", t, "2026-11-17T04:00:00Z");
        assertThrows(Exception.class, () -> insert(a, a, "내 집에", t, null));                                      // 자기 집
        assertThrows(Exception.class, () -> insert(c, b, "   ", t, null));                                        // 제목 비움
        assertThrows(Exception.class, () -> insert(a, b, "시각 역전", "2026-11-17T04:00:00Z", "2026-11-17T03:00:00Z"));   // 확인이 만든 시각보다 앞
        assertThrows(Exception.class, () -> insert(9999, a, "없는 집", t, null));
        assertThrows(Exception.class, () -> insert(a, 9999, "없는 사람", t, null));
        assertThrows(Exception.class, () -> dsl.execute("insert into neighbor_recommendation(to_user, from_user, title) values (?, ?, 'x')", a, b));   // 시각은 필수
    }

    @Test
    void recommendationSurvivesSenderBookDeletionAndGoesWithUser() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        long bk = book(a, "데미안", "DONE");
        mvc.perform(POST(a, house("bobby"), Map.of("bookId", bk))).andExpect(status().isCreated());
        dsl.execute("delete from book where id = ?", bk);                                                          // 원본을 지워도 복사본은 남는다
        mvc.perform(GET(b, "/me/recommendation")).andExpect(status().isOk()).andExpect(jsonPath("$.book.title").value("데미안"));
        dsl.execute("delete from app_user where id = ?", a);                                                       // 보낸 사람이 없어지면 추천도 함께
        mvc.perform(GET(b, "/me/recommendation")).andExpect(status().isNoContent());
    }
}
