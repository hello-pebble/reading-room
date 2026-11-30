package kr.readingroom.app;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;

/** 친구 요청·수락·거절·취소·삭제 (결정 #107). 사람은 공개 번호로만 가리키고 내부 id·관계 행 id는 밖에 나가지 않는다. */
class FriendTest extends ApiTestBase {
    String ask(long from, long to, int status) throws Exception {
        return mvc.perform(POST(from, "/friends/requests", Map.of("publicId", publicId(to)))).andExpect(status().is(status))
                .andReturn().getResponse().getContentAsString();
    }

    void befriend(long a, long b) throws Exception {
        ask(a, b, 201);
        mvc.perform(POST(b, "/friends/requests/" + publicId(a) + "/accept", Map.of())).andExpect(status().isOk());
    }

    int rows() {
        return dsl.fetchOne("select count(*) as n from friendship").get("n", Integer.class);
    }

    @Test
    void requestThenAcceptShowsOnBothListsWithoutInternalIds() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        mvc.perform(POST(a, "/friends/requests", Map.of("publicId", publicId(b)))).andExpect(status().isCreated())
                .andExpect(jsonPath("$.publicId").value(publicId(b))).andExpect(jsonPath("$.nickname").value("bobby"))
                .andExpect(jsonPath("$.relation").value("SENT")).andExpect(jsonPath("$.id").doesNotExist());
        mvc.perform(GET(a, "/friends")).andExpect(status().isOk()).andExpect(jsonPath("$.friends.length()").value(0))
                .andExpect(jsonPath("$.sent[0].publicId").value(publicId(b))).andExpect(jsonPath("$.sent[0].requestedAt").value("2026-11-17T03:00:00Z"))
                .andExpect(jsonPath("$.received.length()").value(0));
        mvc.perform(GET(b, "/friends")).andExpect(jsonPath("$.received[0].publicId").value(publicId(a))).andExpect(jsonPath("$.received[0].nickname").value("alice"));
        mvc.perform(GET(b, "/friends/lookup?publicId=" + publicId(a))).andExpect(jsonPath("$.relation").value("RECEIVED"));
        clock.advance(java.time.Duration.ofMinutes(5));
        mvc.perform(POST(b, "/friends/requests/" + publicId(a) + "/accept", Map.of())).andExpect(status().isOk())
                .andExpect(jsonPath("$.publicId").value(publicId(a))).andExpect(jsonPath("$.since").value("2026-11-17T03:05:00Z"));
        for (long[] p : new long[][] {{a, b}, {b, a}}) {
            mvc.perform(GET(p[0], "/friends")).andExpect(jsonPath("$.friends.length()").value(1))
                    .andExpect(jsonPath("$.friends[0].publicId").value(publicId(p[1]))).andExpect(jsonPath("$.friends[0].avatar").exists())
                    .andExpect(jsonPath("$.friends[0].id").doesNotExist()).andExpect(jsonPath("$.sent.length()").value(0)).andExpect(jsonPath("$.received.length()").value(0));
            mvc.perform(GET(p[0], "/friends/lookup?publicId=" + publicId(p[1]))).andExpect(jsonPath("$.relation").value("FRIEND"));
        }
        assertThat(rows()).isEqualTo(1);
    }

    @Test
    void lookupAndRequestRejectSelfMissingAndMalformed() throws Exception {
        long a = newUser("alice");
        mvc.perform(GET(a, "/friends/lookup?publicId=" + publicId(a))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("SELF_FRIEND"));
        mvc.perform(GET(a, "/friends/lookup?publicId=00000000-0000-4000-8000-000000000000")).andExpect(status().isNotFound()).andExpect(jsonPath("$.error").value("USER_NOT_FOUND"));
        mvc.perform(GET(a, "/friends/lookup?publicId=1-1-1-1-1")).andExpect(status().isNotFound());
        mvc.perform(GET(a, "/friends/lookup")).andExpect(status().isNotFound());
        ask(a, a, 400);
        mvc.perform(POST(a, "/friends/requests", Map.of("publicId", "nope"))).andExpect(status().isNotFound());
        mvc.perform(POST(a, "/friends/requests", Map.of())).andExpect(status().isNotFound());
        long b = newUser("bobby");
        mvc.perform(GET(a, "/friends/lookup?publicId=" + publicId(b).toUpperCase())).andExpect(status().isOk())
                .andExpect(jsonPath("$.nickname").value("bobby")).andExpect(jsonPath("$.relation").value("NONE"));
        assertThat(rows()).isZero();
    }

    @Test
    void everyoneHasAShortFriendCodeAndCanBeFoundByIt() throws Exception {
        long a = newUser("alice"), b = newUser("bob");
        String code = body(mvc.perform(GET(b, "/me")).andExpect(status().isOk()).andReturn()).get("friendCode").asText();
        assertThat(code).matches("[A-HJ-NP-Z2-9]{6}");   // 헷갈리는 0·O·1·I 없이 6자리
        assertThat(body(mvc.perform(GET(a, "/me")).andReturn()).get("friendCode").asText()).isNotEqualTo(code);
        // 소문자·앞뒤 공백도 찾는다. 찾은 사람은 공개 번호로 요청한다
        mvc.perform(as(a, org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/friends/lookup").param("code", " " + code.toLowerCase() + " "))).andExpect(status().isOk())
                .andExpect(jsonPath("$.publicId").value(publicId(b))).andExpect(jsonPath("$.nickname").value("bob"))
                .andExpect(jsonPath("$.relation").value("NONE"));
        mvc.perform(GET(a, "/friends/lookup?code=ZZZZZZ")).andExpect(status().isNotFound()).andExpect(jsonPath("$.error").value("USER_NOT_FOUND"));
        String mine = body(mvc.perform(GET(a, "/me")).andReturn()).get("friendCode").asText();
        mvc.perform(GET(a, "/friends/lookup?code=" + mine)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("SELF_FRIEND"));
        assertThat(dsl.fetchCount(dsl.selectFrom("app_user").where("friend_code is null"))).isZero();
    }

    @Test
    void searchByNicknameFindsPeopleEvenAfterTheyRenameAndKeepsTheSameFriend() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        newUser("bob");
        newUser("carol");
        // 정확히 같은 이름이 먼저, 그다음 이름에 들어 있는 사람. 나는 빠진다
        var r = body(mvc.perform(GET(a, "/friends/search?nickname=bob")).andExpect(status().isOk()).andReturn());
        assertThat(r).hasSize(2);
        assertThat(r.get(0).get("nickname").asText()).isEqualTo("bob");
        assertThat(r.get(1).get("nickname").asText()).isEqualTo("bobby");
        assertThat(r.get(0).get("relation").asText()).isEqualTo("NONE");
        assertThat(r.get(0).has("id")).isFalse();
        // %·_는 글자 그대로 찾는다(닉네임에는 없는 글자라 아무도 안 나온다. 모두가 나오면 안 된다)
        assertThat(body(mvc.perform(as(a, org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/friends/search").param("nickname", "%"))).andReturn())).isEmpty();
        assertThat(body(mvc.perform(as(a, org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/friends/search").param("nickname", "_"))).andReturn())).isEmpty();
        assertThat(body(mvc.perform(GET(a, "/friends/search?nickname=alice")).andReturn())).isEmpty();   // 나는 안 나온다
        mvc.perform(as(a, org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/friends/search").param("nickname", " "))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_NICKNAME"));
        // 친구가 된 뒤 닉네임을 바꿔도 같은 친구다(공개 번호로 이어져 있다)
        befriend(a, b);
        mvc.perform(PUT(b, "/me/nickname", java.util.Map.of("nickname", "새이름"))).andExpect(status().isOk());
        r = body(mvc.perform(as(a, org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/friends/search").param("nickname", "새이름"))).andReturn());
        assertThat(r.get(0).get("relation").asText()).isEqualTo("FRIEND");
        assertThat(r.get(0).get("publicId").asText()).isEqualTo(publicId(b));
        assertThat(body(mvc.perform(GET(a, "/friends")).andReturn()).get("friends").get(0).get("nickname").asText()).isEqualTo("새이름");
        assertThat(body(mvc.perform(GET(a, "/friends/search?nickname=bobby")).andReturn())).isEmpty();   // 옛 이름으로는 안 나온다
    }

    @Test
    void duplicateAndCrossingRequestsDoNotMakeSecondRowOrAutoAccept() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        ask(a, b, 201);
        assertThat(ask(a, b, 200)).contains("\"relation\":\"SENT\"");           // 이미 보낸 요청: 같은 답, 새 행 없음
        assertThat(ask(b, a, 409)).contains("REQUEST_RECEIVED");                // 상대가 먼저 보냄: 자동 수락 없음
        assertThat(rows()).isEqualTo(1);
        mvc.perform(GET(b, "/friends")).andExpect(jsonPath("$.friends.length()").value(0));
        mvc.perform(POST(b, "/friends/requests/" + publicId(a) + "/accept", Map.of())).andExpect(status().isOk());
        assertThat(ask(a, b, 409)).contains("ALREADY_FRIENDS");
    }

    @Test
    void onlyTheRightSideCanAcceptRejectOrCancel() throws Exception {
        long a = newUser("alice"), b = newUser("bobby"), c = newUser("carol");
        ask(a, b, 201);
        mvc.perform(POST(a, "/friends/requests/" + publicId(b) + "/accept", Map.of())).andExpect(status().isNotFound()).andExpect(jsonPath("$.error").value("REQUEST_NOT_FOUND")); // 보낸 사람은 수락 못 함
        mvc.perform(POST(c, "/friends/requests/" + publicId(a) + "/accept", Map.of())).andExpect(status().isNotFound());       // 남의 요청
        mvc.perform(POST(a, "/friends/requests/" + publicId(b) + "/reject", Map.of())).andExpect(status().isNotFound());
        mvc.perform(DELETE(b, "/friends/requests/" + publicId(a))).andExpect(status().isNotFound());                          // 받은 사람은 취소가 아니라 거절
        mvc.perform(DELETE(a, "/friends/" + publicId(b))).andExpect(status().isNotFound()).andExpect(jsonPath("$.error").value("FRIEND_NOT_FOUND"));
        mvc.perform(POST(b, "/friends/requests/" + publicId(a) + "/reject", Map.of())).andExpect(status().isNoContent());
        mvc.perform(POST(b, "/friends/requests/" + publicId(a) + "/accept", Map.of())).andExpect(status().isNotFound());       // 이미 처리됨
        mvc.perform(GET(a, "/friends")).andExpect(jsonPath("$.sent.length()").value(0));                                    // 보낸 쪽 대기 목록에서 사라짐
        mvc.perform(GET(b, "/friends")).andExpect(jsonPath("$.received.length()").value(0));
    }

    @Test
    void cancelAndDeleteWork() throws Exception {
        long a = newUser("alice"), b = newUser("bobby"), c = newUser("carol");
        ask(a, b, 201);
        mvc.perform(DELETE(a, "/friends/requests/" + publicId(b))).andExpect(status().isNoContent());
        mvc.perform(GET(b, "/friends")).andExpect(jsonPath("$.received.length()").value(0));
        befriend(a, c);
        mvc.perform(DELETE(c, "/friends/" + publicId(a))).andExpect(status().isNoContent());   // 어느 쪽이든 삭제할 수 있다
        mvc.perform(GET(a, "/friends")).andExpect(jsonPath("$.friends.length()").value(0));
        mvc.perform(GET(c, "/friends/lookup?publicId=" + publicId(a))).andExpect(jsonPath("$.relation").value("NONE"));
    }

    @Test
    void endedPairsWaitADayBeforeAnyoneAsksAgain() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        ask(a, b, 201);
        mvc.perform(POST(b, "/friends/requests/" + publicId(a) + "/reject", Map.of())).andExpect(status().isNoContent());
        assertThat(ask(a, b, 429)).contains("FRIEND_COOLDOWN")
                .contains("지금은 친구 요청을 보낼 수 없어요").doesNotContain("이 사람");   // 거절당했는지 드러나지 않는 문구 (결정 #115)
        assertThat(ask(b, a, 429)).contains("FRIEND_COOLDOWN");                 // 두 사람 누구도
        clock.advance(java.time.Duration.ofMinutes(24 * 60));
        ask(b, a, 201);                                                          // 하루 뒤에는 같은 행을 다시 쓴다
        assertThat(rows()).isEqualTo(1);
        mvc.perform(GET(a, "/friends")).andExpect(jsonPath("$.received[0].publicId").value(publicId(b)));
        mvc.perform(POST(a, "/friends/requests/" + publicId(b) + "/accept", Map.of())).andExpect(status().isOk());
        mvc.perform(DELETE(a, "/friends/" + publicId(b))).andExpect(status().isNoContent());
        clock.advance(java.time.Duration.ofMinutes(60));
        assertThat(ask(b, a, 429)).contains("FRIEND_COOLDOWN");                 // 삭제 뒤에도
    }

    @Test
    void requestRateAndPendingLimits() throws Exception {
        long a = newUser("alice");
        for (int i = 0; i < 5; i++) ask(a, newUser("u" + i), 201);
        assertThat(ask(a, newUser("late"), 429)).contains("TOO_MANY_FRIEND_REQUESTS"); // 분당 5번
        clock.advance(java.time.Duration.ofMinutes(2));
        ask(a, newUser("next"), 201);
        // 보낸 대기 요청 50개: 미리 넣어 둔다(하루 30번 제한과 따로 확인)
        long c = newUser("carol");
        for (int i = 0; i < 50; i++) pendingFrom(c, newUser("p" + i));
        assertThat(ask(c, newUser("over"), 409)).contains("TOO_MANY_PENDING");
    }

    @Test
    void dailyLimit() throws Exception {
        long a = newUser("alice");
        for (int i = 0; i < 30; i++) {
            ask(a, newUser("u" + i), 201);
            if (i % 5 == 4) clock.advance(java.time.Duration.ofMinutes(2));
        }
        assertThat(ask(a, newUser("late"), 429)).contains("TOO_MANY_FRIEND_REQUESTS");
    }

    void pendingFrom(long from, long to) {
        dsl.execute("insert into friendship(user_lo, user_hi, requester, status, requested_at) values (least(?::bigint, ?::bigint), greatest(?::bigint, ?::bigint), ?, 'PENDING', now())",
                from, to, from, to, from);
    }

    @Test
    void dbKeepsOneRowPerSortedPair() {
        assertThat(org.junit.jupiter.api.Assertions.assertThrows(Exception.class, () -> {
            long a = newUser("alice"), b = newUser("bobby");
            dsl.execute("insert into friendship(user_lo, user_hi, requester, status, requested_at) values (?, ?, ?, 'PENDING', now())", b, a, b); // 정렬 안 된 쌍
        })).isNotNull();
    }

    @Test
    void crossingRequestsAtOnceLeaveOnePendingAndNoDeadlock() throws Exception {
        for (int round = 0; round < 5; round++) {
            long a = newUser("a" + round), b = newUser("b" + round);
            var pool = Executors.newFixedThreadPool(2);
            List<Callable<Integer>> calls = List.of(
                    () -> mvc.perform(POST(a, "/friends/requests", Map.of("publicId", publicId(b)))).andReturn().getResponse().getStatus(),
                    () -> mvc.perform(POST(b, "/friends/requests", Map.of("publicId", publicId(a)))).andReturn().getResponse().getStatus());
            List<Integer> st = new ArrayList<>();
            for (var f : pool.invokeAll(calls)) st.add(f.get());
            pool.shutdown();
            assertThat(st).containsExactlyInAnyOrder(201, 409);
        }
        assertThat(dsl.fetchOne("select count(*) as n from friendship where status = 'PENDING'").get("n", Integer.class)).isEqualTo(5);
    }

    @Test
    void acceptAndCancelAtOnceOnlyOneWins() throws Exception {
        for (int round = 0; round < 5; round++) {
            long a = newUser("a" + round), b = newUser("b" + round);
            ask(a, b, 201);
            var pool = Executors.newFixedThreadPool(2);
            List<Callable<Integer>> calls = List.of(
                    () -> mvc.perform(POST(b, "/friends/requests/" + publicId(a) + "/accept", Map.of())).andReturn().getResponse().getStatus(),
                    () -> mvc.perform(DELETE(a, "/friends/requests/" + publicId(b))).andReturn().getResponse().getStatus());
            List<Integer> st = new ArrayList<>();
            for (var f : pool.invokeAll(calls)) st.add(f.get());
            pool.shutdown();
            assertThat(st.stream().filter(s -> s == 200 || s == 204).count()).isEqualTo(1);
            assertThat(st).contains(404);
        }
    }

    @Test
    void pendingLimitHoldsUnderConcurrentRequests() throws Exception {
        long c = newUser("carol");
        for (int i = 0; i < 48; i++) pendingFrom(c, newUser("p" + i));
        List<Long> targets = new ArrayList<>();
        for (int i = 0; i < 5; i++) targets.add(newUser("t" + i));
        var pool = Executors.newFixedThreadPool(5);
        List<Callable<Integer>> calls = new ArrayList<>();
        for (long t : targets) calls.add(() -> mvc.perform(POST(c, "/friends/requests", Map.of("publicId", publicId(t)))).andReturn().getResponse().getStatus());
        int created = 0;
        for (var f : pool.invokeAll(calls)) if (f.get() == 201) created++;
        pool.shutdown();
        assertThat(created).isEqualTo(2);
        assertThat(dsl.fetchOne("select count(*) as n from friendship where requester = ? and status = 'PENDING'", c).get("n", Integer.class)).isEqualTo(50);
    }

    @Test
    void friendsAreListedInTheOrderTheyBecameFriends() throws Exception {
        long me = newUser("me");
        List<String> order = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            long f = newUser("f" + i);
            ask(f, me, 201);
            order.add(publicId(f));
        }
        for (int i = 8; i >= 0; i--) {          // 거꾸로 수락: 수락한 순서가 집 순서
            clock.advance(java.time.Duration.ofMinutes(1));
            mvc.perform(POST(me, "/friends/requests/" + order.get(i) + "/accept", Map.of())).andExpect(status().isOk());
        }
        var list = body(mvc.perform(GET(me, "/friends")).andReturn()).get("friends");
        assertThat(list.size()).isEqualTo(9);
        for (int i = 0; i < 9; i++) assertThat(list.get(i).get("publicId").asText()).isEqualTo(order.get(8 - i));
    }
}
