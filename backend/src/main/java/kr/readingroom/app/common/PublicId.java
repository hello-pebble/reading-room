package kr.readingroom.app.common;

import java.util.UUID;
import java.util.regex.Pattern;

/** 사용자 공개 번호(무작위 UUID, 결정 #69) 읽기. 8-4-4-4-12 모양만 인정한다(대소문자 무시). UUID.fromString은 "1-1-1-1-1" 같은 느슨한 모양도 받아서 먼저 모양을 확인한다. */
public final class PublicId {
    private static final Pattern SHAPE = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    private PublicId() {}

    /** 모양이 맞으면 UUID, 아니면 null (호출하는 쪽이 "없는 사람"으로 404를 낸다) */
    public static UUID parse(String s) {
        return s != null && SHAPE.matcher(s).matches() ? UUID.fromString(s) : null;
    }
}
