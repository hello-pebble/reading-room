-- 추천에 함께 보내는 문구(내가 남긴 한줄평·메모·인용구에서 고른 것, 결정 #135). 길이는 메모와 같다
ALTER TABLE neighbor_recommendation ADD COLUMN message varchar(2000);
