package kr.readingroom.app.saju;

import java.time.Clock;
import java.time.LocalDate;
import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import kr.readingroom.app.common.ApiException;
import kr.readingroom.app.common.ClockConfig;
import kr.readingroom.app.saju.dto.SajuRequest;
import kr.readingroom.app.saju.dto.SajuResponse;
import org.jooq.Record;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * 사주방 결과 저장·공개 (결정 #151). 이벤트 마지막 날(한국 시간)까지만 저장을 받고 결과를 내보낸다.
 * 기간이 끝나도 행은 지우지 않고 내려 주지만 않는다.
 */
@Service
public class SajuService {
    static final LocalDate LAST_DAY = LocalDate.of(2027, 2, 28);
    private static final Set<String> ELEMENTS = Set.of("WOOD", "FIRE", "EARTH", "METAL", "WATER");
    private final SajuRepository saju;
    private final Clock clock;

    public SajuService(SajuRepository saju, Clock clock) {
        this.saju = saju;
        this.clock = clock;
    }

    /** 내 결과. 없거나 기간이 끝났으면 null */
    public SajuResponse mine(long userId) {
        if (closed()) return null;
        Record r = saju.find(userId);
        return r == null ? null : response(r);
    }

    public SajuResponse save(long userId, SajuRequest body) {
        if (closed()) throw new ApiException(HttpStatus.GONE, "SAJU_CLOSED", "사주방 이벤트가 끝났어요");
        if (body == null || !known(body.dayElement()) || !known(body.lackingElement()))
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_SAJU", "운세 결과를 알 수 없어요. 운세를 다시 봐 주세요");
        saju.save(userId, body.dayElement(), body.lackingElement(), clock.instant());
        return new SajuResponse(body.dayElement(), body.lackingElement());
    }

    /** 공개 번호 → 결과. 결과가 없는 사람은 빠지고, 기간이 끝났으면 비어 있다 */
    public Map<String, SajuResponse> byPublicIds(Collection<String> publicIds) {
        if (publicIds.isEmpty() || closed()) return Map.of();
        return saju.findByPublicIds(publicIds).stream()
                .collect(Collectors.toMap(r -> r.get("public_id", String.class), SajuService::response));
    }

    private boolean closed() {
        return LocalDate.ofInstant(clock.instant(), ClockConfig.SEOUL).isAfter(LAST_DAY);
    }

    private static boolean known(String element) {
        return element != null && ELEMENTS.contains(element);   // Set.of는 contains(null)이 예외다
    }

    private static SajuResponse response(Record r) {
        return new SajuResponse(r.get("day_element", String.class), r.get("lacking_element", String.class));
    }
}
