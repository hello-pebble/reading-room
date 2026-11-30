package kr.readingroom.app.common.dto;


/** version: 이미지를 만들 때 넣은 git 태그(예: v0.3.0). 없으면 dev (결정 #108) */
public record HealthResponse(String status, String version) {}
