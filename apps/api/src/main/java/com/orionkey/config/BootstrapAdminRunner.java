package com.orionkey.config;

import com.orionkey.constant.UserRole;
import com.orionkey.entity.User;
import com.orionkey.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

@Slf4j
@Component
@Order(10)
@RequiredArgsConstructor
public class BootstrapAdminRunner implements ApplicationRunner {
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    @Value("${bootstrap-admin.username:}") private String username;
    @Value("${bootstrap-admin.email:}") private String email;
    @Value("${bootstrap-admin.password:}") private String password;

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (!StringUtils.hasText(username) && !StringUtils.hasText(password)) return;
        if (!StringUtils.hasText(username) || !StringUtils.hasText(email)
                || !StringUtils.hasText(password) || password.length() < 16) {
            throw new IllegalStateException("管理员初始化配置不完整，ADMIN_PASSWORD 必须至少 16 位");
        }
        if (userRepository.existsByUsername(username) || userRepository.existsByEmail(email)) return;

        User admin = new User();
        admin.setUsername(username);
        admin.setEmail(email);
        admin.setPasswordHash(passwordEncoder.encode(password));
        admin.setRole(UserRole.ADMIN);
        userRepository.save(admin);
        log.warn("已创建初始管理员 {}，请立即从部署环境移除 ADMIN_PASSWORD", username);
    }
}
