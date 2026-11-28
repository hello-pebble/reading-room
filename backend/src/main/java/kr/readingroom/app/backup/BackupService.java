package kr.readingroom.app.backup;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import kr.readingroom.app.backup.dto.BackupSummary;
import kr.readingroom.app.calendar.dto.GoalChange;
import kr.readingroom.app.common.ApiException;
import kr.readingroom.app.common.ClockConfig;
import kr.readingroom.app.common.Db;
import kr.readingroom.app.common.IdempotencyRepository;
import kr.readingroom.app.user.UserRepository;
import org.jooq.Record;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 내 책장 JSON 백업·복원 (결정 #106). 내보내기는 한 스냅샷에서 개인 기록 전체를, 복원은 빈 책장에만 한 트랜잭션으로 넣는다.
 * 파일은 사용자가 고칠 수 있으므로 허용한 필드만 현재 도메인 규칙으로 다시 검사하고, 서버 id·사용자는 파일에서 읽지 않는다.
 * 원칙: 내보낸 정상 파일은 반드시 다시 가져와진다(검사는 서버가 저장할 수 있는 값보다 좁지 않다).
 */
@Service
public class BackupService {
    public static final String FORMAT = "reading-room-backup";
    public static final int VERSION = 1;
    /** 내보내기·가져오기 공통 한도. 내보낸 파일이 가져오기 한도에 걸리지 않게 같은 값을 쓴다 */
    public static final int MAX_BYTES = 10 * 1024 * 1024;
    static final String PATH = "/me/backup/import";
    static final List<String> EXCLUDED = List.of("공유방 대화 스냅샷", "공유방 참여·초대", "광장 대화", "이웃 추천", "닉네임·아바타", "계정 정보·복구 코드");
    private static final Set<String> STATUSES = Set.of("READING", "DONE", "DROPPED", "LATER");
    private static final Set<String> NOTE_TYPES = Set.of("MEMO", "QUOTE");
    private static final Set<String> SOURCES = Set.of("TIMER", "MANUAL");
    private static final Set<String> ENDED_BY = Set.of("LAMP", "PIP", "NOTIFICATION", "CONFIRM", "FINISH", "MANUAL");

    public record Note(String type, String content, Integer page, Instant createdAt) {}
    public record Rec(Instant startedAt, Instant endedAt, String source, String endedBy, Integer startPage, Integer endPage, String memo) {}
    public record Book(String isbn, String title, String author, String coverUrl, Integer totalPages, int currentPage, String status,
                       Integer rating, String oneLineReview, Instant startedAt, Instant finishedAt, Instant createdAt, List<Note> notes, List<Rec> records) {}
    public record Stay(Instant enteredAt, Instant leftAt) {}
    public record Goal(String month, int goal, List<GoalChange> changes, Instant updatedAt) {}
    public record BackupFile(String format, int version, String backupId, Instant exportedAt, String timezone,
                             List<Book> books, List<Stay> campStays, List<Goal> monthlyGoals, List<String> excluded) {}

    private final BackupRepository repo;
    private final UserRepository users;
    private final IdempotencyRepository done;
    private final Clock clock;
    private final ObjectMapper json;

    public BackupService(BackupRepository repo, UserRepository users, IdempotencyRepository done, Clock clock, ObjectMapper json) {
        this.repo = repo;
        this.users = users;
        this.done = done;
        this.clock = clock;
        this.json = json;
    }

    // ---- 내보내기 ----

    /** 한 트랜잭션의 같은 스냅샷에서 읽는다(REPEATABLE READ). 한도를 넘으면 일부만 주지 않고 413 */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public String export(long userId) {
        Map<Long, List<Note>> notes = new HashMap<>();
        for (Record n : repo.notes(userId))
            notes.computeIfAbsent(n.get("book_id", Long.class), k -> new ArrayList<>())
                    .add(new Note(n.get("type", String.class), n.get("content", String.class), n.get("page", Integer.class), Db.instant(n, "created_at")));
        Map<Long, List<Rec>> recs = new HashMap<>();
        for (Record r : repo.records(userId))
            recs.computeIfAbsent(r.get("book_id", Long.class), k -> new ArrayList<>())
                    .add(new Rec(Db.instant(r, "started_at"), Db.instant(r, "ended_at"), r.get("source", String.class), r.get("ended_by", String.class),
                            r.get("start_page", Integer.class), r.get("end_page", Integer.class), r.get("memo", String.class)));
        List<Book> books = new ArrayList<>();
        for (Record b : repo.books(userId)) {
            long id = b.get("id", Long.class);
            books.add(new Book(b.get("isbn", String.class), b.get("title", String.class), b.get("author", String.class), b.get("cover_url", String.class),
                    b.get("total_pages", Integer.class), b.get("current_page", Integer.class), b.get("status", String.class),
                    b.get("rating", Integer.class), b.get("one_line_review", String.class),
                    Db.instant(b, "started_at"), Db.instant(b, "finished_at"), Db.instant(b, "created_at"),
                    notes.getOrDefault(id, List.of()), recs.getOrDefault(id, List.of())));
        }
        List<Stay> stays = new ArrayList<>();
        for (Record s : repo.campStays(userId)) stays.add(new Stay(Db.instant(s, "entered_at"), Db.instant(s, "left_at")));
        List<Goal> goals = new ArrayList<>();
        for (Record g : repo.goals(userId))
            goals.add(new Goal(g.get("year_month", String.class).trim(), g.get("goal", Integer.class),
                    GoalChange.list(read(g.get("changes", String.class))), Db.instant(g, "updated_at")));
        String out = write(new BackupFile(FORMAT, VERSION, UUID.randomUUID().toString(), clock.instant(), "Asia/Seoul", books, stays, goals, EXCLUDED));
        if (out.getBytes(StandardCharsets.UTF_8).length > MAX_BYTES)
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "BACKUP_TOO_LARGE", "기록이 많아 한 파일(10MB)에 담을 수 없어요");
        return out;
    }

    // ---- 미리보기·복원 ----

    /** 쓰기 없이 검사만 한다 */
    @Transactional(readOnly = true)
    public BackupSummary preview(long userId, JsonNode node) {
        BackupFile f = parse(node);
        requireEmpty(userId);
        return summary(f);
    }

    /**
     * 사용자 잠금 → 같은 backupId로 이미 복원했는지(같은 내용이면 그 결과, 다르면 409) → 다시 검사 → 빈 책장 확인 → 전부 넣기.
     * 하나라도 실패하면 트랜잭션 전체가 되돌아간다.
     */
    @Transactional
    public BackupSummary restore(long userId, JsonNode node) {
        if (users.lock(userId) == null) throw new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "사용자를 찾을 수 없어요");
        BackupFile f = parse(node);
        String key = "backup:" + f.backupId();
        String hash = sha256(write(node));
        Record prev = done.find(userId, key);
        if (prev != null) {
            JsonNode saved = read(prev.get("body", String.class));
            if (!PATH.equals(prev.get("path", String.class)) || !hash.equals(saved.path("hash").asText()))
                throw new ApiException(HttpStatus.CONFLICT, "BACKUP_ID_REUSED", "이미 다른 내용으로 복원한 백업 번호예요. 원래 백업 파일을 써 주세요");
            return json.convertValue(saved.get("result"), BackupSummary.class);
        }
        requireEmpty(userId);
        repo.deleteGoals(userId); // 가입 때 자동으로 만든 기본 목표 1행
        for (Book b : f.books()) {
            long bookId = repo.insertBook(userId, b);
            for (Note n : b.notes()) repo.insertNote(bookId, n);
            for (Rec r : b.records()) repo.insertRecord(userId, bookId, r);
        }
        for (Stay s : f.campStays()) repo.insertCampStay(userId, s);
        for (Goal g : f.monthlyGoals()) repo.insertGoal(userId, g, write(g.changes()));
        BackupSummary result = summary(f);
        done.insert(userId, key, PATH, 200, write(Map.of("hash", hash, "result", result)));
        return result;
    }

    private void requireEmpty(long userId) {
        if (!repo.isEmpty(userId))
            throw new ApiException(HttpStatus.CONFLICT, "NOT_EMPTY",
                    "기록이 있는 책장에는 가져올 수 없어요. 지금 계정의 복구 코드를 먼저 보관한 뒤 다른 브라우저의 새 책장에서 가져와 주세요");
    }

    private static BackupSummary summary(BackupFile f) {
        int notes = 0, recs = 0;
        for (Book b : f.books()) {
            notes += b.notes().size();
            recs += b.records().size();
        }
        return new BackupSummary(f.exportedAt(), f.books().size(), notes, recs, f.campStays().size(), f.monthlyGoals().size(), EXCLUDED);
    }

    // ---- 파일 검사 (첫 오류에서 400 BAD_BACKUP) ----

    BackupFile parse(JsonNode n) {
        if (n == null || !n.isObject() || !FORMAT.equals(n.path("format").asText()))
            throw bad("독서 마을 책장 백업 파일이 아니에요");
        if (!n.path("version").isInt() || n.path("version").asInt() != VERSION)
            throw bad("지원하지 않는 백업 버전이에요. 독서 마을을 새로 고친 뒤 다시 시도해 주세요");
        String backupId = n.path("backupId").asText("");
        try {
            if (backupId.length() != 36) throw new IllegalArgumentException();
            UUID.fromString(backupId);
        } catch (IllegalArgumentException e) {
            throw bad("백업 번호(backupId)가 올바르지 않아요");
        }
        Instant exportedAt = instant(n, "exportedAt", true, "백업 정보");
        Instant now = clock.instant();
        LocalDate today = LocalDate.ofInstant(now, ClockConfig.SEOUL);

        List<Book> books = new ArrayList<>();
        int reading = 0, i = 0;
        for (JsonNode b : array(n, "books", "백업")) {
            String w = (++i) + "번째 책";
            String title = text(b, "title", 200, true, w);
            if (title.isBlank()) throw bad(w + ": 제목이 비어 있어요");
            String status = oneOf(b, "status", STATUSES, true, w);
            if ("READING".equals(status) && ++reading > 1) throw bad("읽는 중인 책이 두 권 이상이에요");
            String cover = text(b, "coverUrl", 1000, false, w);
            if (cover != null && !cover.startsWith("https://") && !cover.startsWith("http://")) cover = null; // 기본 표지
            List<Note> notes = new ArrayList<>();
            int j = 0;
            for (JsonNode m : array(b, "notes", w)) {
                String wm = w + "의 " + (++j) + "번째 메모";
                String content = text(m, "content", 2000, true, wm);
                if (content.isEmpty()) throw bad(wm + ": 내용이 비어 있어요");
                notes.add(new Note(oneOf(m, "type", NOTE_TYPES, true, wm), content, integer(m, "page", 0, 9999, wm), instant(m, "createdAt", true, wm)));
            }
            List<Rec> recs = new ArrayList<>();
            j = 0;
            for (JsonNode r : array(b, "records", w)) {
                String wr = w + "의 " + (++j) + "번째 독서 기록";
                Instant s = instant(r, "startedAt", true, wr), e = instant(r, "endedAt", true, wr);
                Duration d = Duration.between(s, e);
                // 직접 기록은 그날 정오 기준이라 끝 시각이 지금보다 뒤일 수 있다: 시작한 한국 날짜만 오늘 이하로 본다
                if (d.toSeconds() < 60 || d.compareTo(Duration.ofHours(10)) > 0 || LocalDate.ofInstant(s, ClockConfig.SEOUL).isAfter(today))
                    throw bad(wr + ": 시간을 확인해 주세요");
                recs.add(new Rec(s, e, oneOf(r, "source", SOURCES, true, wr), oneOf(r, "endedBy", ENDED_BY, false, wr),
                        integer(r, "startPage", 0, 9999, wr), integer(r, "endPage", 0, 9999, wr), text(r, "memo", 500, false, wr)));
            }
            Integer current = integer(b, "currentPage", 0, 9999, w);
            books.add(new Book(text(b, "isbn", 20, false, w), title, text(b, "author", 200, false, w), cover,
                    integer(b, "totalPages", 1, 9999, w), current == null ? 0 : current, status,
                    integer(b, "rating", 1, 5, w), text(b, "oneLineReview", 500, false, w),
                    instant(b, "startedAt", false, w), instant(b, "finishedAt", false, w), instant(b, "createdAt", true, w), notes, recs));
        }

        List<Stay> stays = new ArrayList<>();
        i = 0;
        for (JsonNode s : array(n, "campStays", "백업")) {
            String w = (++i) + "번째 모닥불 시간";
            Instant in = instant(s, "enteredAt", true, w), out = instant(s, "leftAt", true, w);
            if (Duration.between(in, out).toSeconds() < 60 || out.isAfter(now)) throw bad(w + ": 시간을 확인해 주세요");
            stays.add(new Stay(in, out));
        }

        List<Goal> goals = new ArrayList<>();
        Set<String> months = new HashSet<>();
        YearMonth thisMonth = YearMonth.from(today);
        for (JsonNode g : array(n, "monthlyGoals", "백업")) {
            String month = g.path("month").asText("");
            String w = month + " 월 목표";
            YearMonth ym;
            try {
                ym = YearMonth.parse(month);
            } catch (DateTimeParseException e) {
                throw bad("월 목표의 달을 확인해 주세요");
            }
            if (ym.isAfter(thisMonth) || !months.add(month)) throw bad(w + ": 달을 확인해 주세요");
            Integer goal = integer(g, "goal", 1, 99, w);
            if (goal == null) throw bad(w + ": 목표가 비어 있어요");
            List<GoalChange> changes = new ArrayList<>();
            for (JsonNode c : array(g, "changes", w)) {
                Integer from = integer(c, "from", 1, 99, w), to = integer(c, "to", 1, 99, w);
                String at = c.path("at").asText("");
                try {
                    LocalDate.parse(at);
                } catch (DateTimeParseException e) {
                    throw bad(w + ": 변경 날짜를 확인해 주세요");
                }
                if (from == null || to == null) throw bad(w + ": 변경 이력을 확인해 주세요");
                changes.add(new GoalChange(at, from, to));
            }
            goals.add(new Goal(month, goal, changes, instant(g, "updatedAt", true, w)));
        }
        return new BackupFile(FORMAT, VERSION, backupId, exportedAt, "Asia/Seoul", books, stays, goals, EXCLUDED);
    }

    private static ApiException bad(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "BAD_BACKUP", message);
    }

    /** 없거나 null이면 빈 목록 */
    private static List<JsonNode> array(JsonNode n, String field, String where) {
        JsonNode a = n.get(field);
        if (a == null || a.isNull()) return List.of();
        if (!a.isArray()) throw bad(where + ": " + field + " 형식을 확인해 주세요");
        List<JsonNode> out = new ArrayList<>();
        for (JsonNode x : a) {
            if (!x.isObject()) throw bad(where + ": " + field + " 형식을 확인해 주세요");
            out.add(x);
        }
        return out;
    }

    /** 글자 수는 Postgres와 같은 코드 포인트로 센다(이모지 1개 = 1자) */
    private static String text(JsonNode n, String field, int max, boolean required, String where) {
        JsonNode v = n.get(field);
        if (v == null || v.isNull()) {
            if (required) throw bad(where + ": " + field + " 값이 없어요");
            return null;
        }
        if (!v.isTextual()) throw bad(where + ": " + field + " 형식을 확인해 주세요");
        String s = v.asText();
        if (s.codePointCount(0, s.length()) > max) throw bad(where + ": " + field + "이(가) " + max + "자를 넘어요");
        return s;
    }

    private static String oneOf(JsonNode n, String field, Set<String> allowed, boolean required, String where) {
        String s = text(n, field, 20, required, where);
        if (s != null && !allowed.contains(s)) throw bad(where + ": " + field + " 값을 확인해 주세요");
        return s;
    }

    private static Integer integer(JsonNode n, String field, int min, int max, String where) {
        JsonNode v = n.get(field);
        if (v == null || v.isNull()) return null;
        if (!v.isIntegralNumber() || v.asLong() < min || v.asLong() > max) throw bad(where + ": " + field + " 값을 확인해 주세요");
        return v.asInt();
    }

    private static Instant instant(JsonNode n, String field, boolean required, String where) {
        String s = text(n, field, 40, required, where);
        if (s == null) return null;
        try {
            return Instant.parse(s);
        } catch (DateTimeParseException e) {
            throw bad(where + ": " + field + " 시각을 확인해 주세요");
        }
    }

    private static String sha256(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private String write(Object o) {
        try {
            return json.writeValueAsString(o);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private JsonNode read(String s) {
        try {
            return json.readTree(s);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }
}
