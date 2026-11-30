-- 짧은 친구 번호 (결정 #113): 공개 번호(UUID 36자) 대신 말로 불러 주기 쉬운 6자리.
-- 헷갈리는 0·O·1·I를 뺀 32글자(영문 대문자·숫자)로 만들고, 아직 쓰지 않은 번호가 나올 때까지 다시 뽑는다.
CREATE FUNCTION gen_friend_code() RETURNS varchar(6) LANGUAGE plpgsql VOLATILE AS $$
DECLARE
    abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    c varchar(6);
BEGIN
    LOOP
        c := '';
        FOR i IN 1..6 LOOP
            c := c || substr(abc, 1 + floor(random() * 32)::int, 1);
        END LOOP;
        EXIT WHEN NOT EXISTS (SELECT 1 FROM app_user WHERE friend_code = c);
    END LOOP;
    RETURN c;
END $$;

ALTER TABLE app_user ADD COLUMN friend_code varchar(6);

-- 이미 있는 사람: 한 줄씩 채워 같은 문장 안에서 겹치지 않게 한다
DO $$
DECLARE r record;
BEGIN
    FOR r IN SELECT id FROM app_user WHERE friend_code IS NULL LOOP
        UPDATE app_user SET friend_code = gen_friend_code() WHERE id = r.id;
    END LOOP;
END $$;

ALTER TABLE app_user ALTER COLUMN friend_code SET DEFAULT gen_friend_code();
ALTER TABLE app_user ALTER COLUMN friend_code SET NOT NULL;
ALTER TABLE app_user ADD CONSTRAINT app_user_friend_code_key UNIQUE (friend_code);
