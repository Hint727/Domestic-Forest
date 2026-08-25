package com.forest.controller;

import com.forest.common.ApiResponse;
import com.forest.common.PageResult;
import com.forest.context.RequestContext;
import com.forest.model.request.ChangePasswordRequest;
import com.forest.model.response.UserProfileResponse;
import com.forest.service.UserService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/user")
@RequiredArgsConstructor
public class UserController {

    private final UserService userService;

    @GetMapping("/profile")
    public ApiResponse<UserProfileResponse> getProfile() {
        return ApiResponse.success(userService.getProfile(RequestContext.getUserId()));
    }

    @PutMapping("/password")
    public ApiResponse<Void> changePassword(@Valid @RequestBody ChangePasswordRequest request) {
        userService.changePassword(RequestContext.getUserId(), request);
        return ApiResponse.success();
    }

    @GetMapping("/orders")
    public ApiResponse<PageResult<?>> getOrders(
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(value = "page_size", defaultValue = "20") int pageSize,
            @RequestParam(required = false) String status) {
        return ApiResponse.success(userService.getOrders(RequestContext.getUserId(), status, page, pageSize));
    }

    @GetMapping("/points")
    public ApiResponse<Map<String, Object>> getPoints(
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(value = "page_size", defaultValue = "20") int pageSize) {
        return ApiResponse.success(userService.getPoints(RequestContext.getUserId(), page, pageSize));
    }
}
