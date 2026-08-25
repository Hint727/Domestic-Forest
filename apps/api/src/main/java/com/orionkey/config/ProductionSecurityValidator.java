package com.orionkey.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

import java.util.Arrays;

@Component
public class ProductionSecurityValidator implements ApplicationRunner {
    private final Environment environment;

    @Value("${jwt.secret}") private String jwtSecret;
    @Value("${security.password-plain:false}") private boolean passwordPlain;
    @Value("${cors.allowed-origins:http://localhost:3000,http://localhost:3001}") private String corsOrigins;

    public ProductionSecurityValidator(Environment environment) {
        this.environment = environment;
    }

    @Override
    public void run(ApplicationArguments args) {
        boolean production = Arrays.stream(environment.getActiveProfiles()).anyMatch("prod"::equalsIgnoreCase);
        if (!production) return;
        if (passwordPlain) throw new IllegalStateException("生产环境禁止 PASSWORD_PLAIN=true");
        if (jwtSecret.length() < 48 || jwtSecret.contains("development") || jwtSecret.contains("change")) {
            throw new IllegalStateException("生产环境必须配置至少 48 字符的随机 JWT_SECRET");
        }
        if (corsOrigins.contains("localhost") || corsOrigins.contains("*")) {
            throw new IllegalStateException("生产环境必须将 CORS_ALLOWED_ORIGINS 配置为实际 HTTPS 域名");
        }
    }
}
