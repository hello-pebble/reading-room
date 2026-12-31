-- 사주방 결과 공개 (결정 #151, docs/DATA_API.md 사주방). 오행 코드 두 개만 둔다: 생년월일·태어난 시간은 서버에 오지 않는다.
-- 사람마다 한 줄이고 다시 보면 덮어쓴다. 계정 행이 지워지면 함께 지워진다.
CREATE TABLE saju_result (
    user_id         bigint PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    day_element     varchar(5) NOT NULL CHECK (day_element IN ('WOOD', 'FIRE', 'EARTH', 'METAL', 'WATER')),
    lacking_element varchar(5) NOT NULL CHECK (lacking_element IN ('WOOD', 'FIRE', 'EARTH', 'METAL', 'WATER')),
    updated_at      timestamptz NOT NULL
);
