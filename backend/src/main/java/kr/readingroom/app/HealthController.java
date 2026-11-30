package kr.readingroom.app;

import kr.readingroom.app.common.dto.HealthResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {
    private final String version;

    /** APP_VERSION은 Dockerfile이 빌드 인자로 받아 넣는다(결정 #108) */
    public HealthController(@Value("${APP_VERSION:dev}") String version) {
        this.version = version;
    }

    @GetMapping("/health")
    public HealthResponse health() {
        return new HealthResponse("ok", version);
    }
}
