package com.forest.service;

import com.forest.model.request.LoginRequest;
import com.forest.model.request.RegisterRequest;
import com.forest.model.response.AuthResponse;
import com.forest.model.response.CaptchaResponse;

public interface AuthService {

    CaptchaResponse generateCaptcha();

    AuthResponse register(RegisterRequest request);

    AuthResponse login(LoginRequest request, String sessionToken);

    void logout();
}
