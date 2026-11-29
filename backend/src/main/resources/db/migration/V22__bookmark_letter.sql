-- 쪽수 책갈피 편지 (결정 #108): 이웃 추천에 "N쪽에 도착하면 열리는" 쪽지를 끼운다. 추천 한 권당 편지 하나라 새 표 대신 열을 더한다.
-- letter_total_pages는 편지가 없어도 보낸 책의 전체 쪽수를 담는다(담기로 만든 나중에 읽을 책의 쪽수, 판본 환산의 분모).
-- recipient_book_id는 받은 사람이 [나중에 읽을 책에 담기]로 이은 자기 책. 열림은 그 책의 현재 쪽으로 계산한다.
ALTER TABLE neighbor_recommendation
    ADD COLUMN letter             text CHECK (letter IS NULL OR length(letter) BETWEEN 1 AND 300),
    ADD COLUMN letter_page        integer CHECK (letter_page IS NULL OR letter_page BETWEEN 1 AND 9999),
    ADD COLUMN letter_total_pages integer CHECK (letter_total_pages IS NULL OR letter_total_pages BETWEEN 1 AND 9999),
    ADD COLUMN recipient_book_id  bigint REFERENCES book(id) ON DELETE SET NULL,
    ADD COLUMN letter_opened_at   timestamptz,
    ADD COLUMN letter_read_at     timestamptz,
    ADD CONSTRAINT letter_with_page CHECK ((letter IS NULL) = (letter_page IS NULL));
CREATE INDEX neighbor_recommendation_recipient_book ON neighbor_recommendation(recipient_book_id) WHERE recipient_book_id IS NOT NULL;
