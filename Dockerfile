# 서버 하나로 화면과 API를 함께 낸다. 빌드: docker build --build-arg APP_VERSION=v0.3.0 -t reading-room:v0.3.0 .
# 버전은 git 태그로 정하고 이미지 태그·/health·이미지 라벨에 같은 값이 들어간다(결정 #108). 없으면 dev
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY backend backend
COPY frontend frontend
RUN cd backend && chmod +x gradlew && ./gradlew bootJar -x test --no-daemon

FROM eclipse-temurin:21-jre
ARG APP_VERSION=dev
LABEL org.opencontainers.image.title="reading-room" org.opencontainers.image.version="$APP_VERSION"
WORKDIR /app
COPY --from=build /src/backend/build/libs/*.jar app.jar
ENV TZ=Asia/Seoul APP_VERSION=$APP_VERSION
EXPOSE 8080
ENTRYPOINT ["java","-jar","/app/app.jar"]
