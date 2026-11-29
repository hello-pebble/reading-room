-- 친구 관계 (결정 #107, docs/DATA_API.md 친구 API)
-- 두 사람 사이 행은 하나: 내부 id를 정렬한 쌍(user_lo < user_hi)에 유일 제약을 둔다. 요청·수락·끝냄을 이 행의 상태로 관리하고,
-- 거절·취소·삭제는 행을 지우지 않고 ENDED와 ended_at을 남겨 24시간 재요청 대기를 계산한다. 다시 요청하면 같은 행을 PENDING으로 되살린다.
-- 계정 행이 지워지면 관계도 함께 지워진다.
CREATE TABLE friendship (
    id           bigserial PRIMARY KEY,
    user_lo      bigint NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    user_hi      bigint NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    requester    bigint NOT NULL,
    status       varchar(10) NOT NULL CHECK (status IN ('PENDING', 'ACCEPTED', 'ENDED')),
    requested_at timestamptz NOT NULL,
    accepted_at  timestamptz,
    ended_at     timestamptz,
    CHECK (user_lo < user_hi),
    CHECK (requester IN (user_lo, user_hi)),
    CHECK (status <> 'ACCEPTED' OR accepted_at IS NOT NULL),
    CHECK (status <> 'ENDED' OR ended_at IS NOT NULL),
    UNIQUE (user_lo, user_hi)
);
-- (user_lo, …) 조회는 유일 제약 인덱스가 맡는다. 보낸 대기 요청 수 세기는 requester로 찾는다.
CREATE INDEX friendship_hi ON friendship(user_hi);
CREATE INDEX friendship_requester_pending ON friendship(requester) WHERE status = 'PENDING';
