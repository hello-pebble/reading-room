-- 계정 복구 코드 (결정 #104): 미리 보관해 두면 기기를 잃어도 기존 계정에 다시 로그인한다.
-- 코드 원문은 저장하지 않고 SHA-256(16진수 64자)만 둔다. 계정마다 하나(새로 만들면 바꾼다), 만료 없이 여러 번 쓴다.
CREATE TABLE recovery_code (
    user_id    bigint PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    code_hash  char(64) NOT NULL UNIQUE,
    created_at timestamptz NOT NULL
);
