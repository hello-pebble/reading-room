package kr.readingroom.app.backup;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import kr.readingroom.app.backup.dto.BackupSummary;
import kr.readingroom.app.common.ApiException;
import kr.readingroom.app.common.UserIdFilter;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RestController;

/** 내 책장 백업 (결정 #106). 모두 로그인한 사용자 자신의 책장만 다룬다. 파일 원문은 로그에 남기지 않는다. */
@RestController
public class BackupController {
    private final BackupService backups;
    private final ObjectMapper json;

    public BackupController(BackupService backups, ObjectMapper json) {
        this.backups = backups;
        this.json = json;
    }

    @GetMapping(value = "/me/backup", produces = MediaType.APPLICATION_JSON_VALUE)
    public String export(@RequestAttribute(UserIdFilter.ATTR) long userId) {
        return backups.export(userId);
    }

    /** 쓰기 없이 검사하고 개수를 돌려준다 */
    @PostMapping("/me/backup/preview")
    public BackupSummary preview(@RequestAttribute(UserIdFilter.ATTR) long userId, HttpServletRequest req) throws IOException {
        return backups.preview(userId, read(req));
    }

    /** 빈 책장에 한 번에 복원한다. 같은 파일을 다시 보내면 처음 결과를 돌려준다 */
    @PostMapping("/me/backup/import")
    public BackupSummary restore(@RequestAttribute(UserIdFilter.ATTR) long userId, HttpServletRequest req) throws IOException {
        return backups.restore(userId, read(req));
    }

    /** 한도(10MB)까지만 읽는다. Content-Length가 없어도(chunked) 넘치면 413 */
    private JsonNode read(HttpServletRequest req) throws IOException {
        byte[] raw = req.getInputStream().readNBytes(BackupService.MAX_BYTES + 1);
        if (raw.length > BackupService.MAX_BYTES)
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "BACKUP_TOO_LARGE", "백업 파일이 너무 커요(10MB까지)");
        try {
            return json.readTree(raw);
        } catch (IOException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_BACKUP", "백업 파일을 읽지 못했어요. 내려받은 파일 그대로인지 확인해 주세요");
        }
    }
}
