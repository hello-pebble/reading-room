-- 가져오기 마감 D-1 푸시를 한 번만 보내기 위한 표시 (결정 #126)
-- 마감 알림 배치(1분)가 이 열을 먼저 채워(claim) 중복 알림을 막는다. 이미 보관 기간이 지난 방은 알리지 않고 표시만 한다.
ALTER TABLE shared_room ADD COLUMN expire_notified_at timestamptz;
