package org.upece.granko.olvmat;

import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.annotation.web.configurers.LogoutConfigurer;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.security.web.authentication.AuthenticationSuccessHandler;
import org.upece.granko.olvmat.entity.enums.AdminRoleEnum;
import org.upece.granko.olvmat.service.AdminDetailService;

import java.util.UUID;

@Configuration
@EnableWebSecurity
@RequiredArgsConstructor
public class SpringSecurityConfig {
    private final AdminDetailService adminDetailService;

    @Value("${remember.me.key:}")
    private String rememberMeKey;

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                .authorizeHttpRequests((requests) -> requests
                        .requestMatchers("/superadmin", "/superadmin/**").hasAuthority("SUPERADMIN")
                        .requestMatchers("/admin", "/admin/**").hasAnyAuthority("ADMIN", "SUPERADMIN")
                        .requestMatchers("/vstup", "/vstup/**").hasAnyAuthority("ADMIN", "VSTUP", "SUPERADMIN")
                        .anyRequest().permitAll()
                )
                .csrf(AbstractHttpConfigurer::disable)
                .formLogin((form) -> form
                        .loginPage("/admin/login")
                        .successHandler(successHandler())
                        .permitAll()
                )
                .exceptionHandling(ex ->
                        ex.accessDeniedHandler(accessDeniedHandler())
                )
                .userDetailsService(adminDetailService)
                .rememberMe(remember -> remember
                        .key(rememberMeKey == null || rememberMeKey.isBlank() ? UUID.randomUUID().toString() : rememberMeKey)
                        .userDetailsService(adminDetailService)
                        .alwaysRemember(true)
                        .tokenValiditySeconds(60 * 60 * 24 * 30)
                )
                .logout(LogoutConfigurer::permitAll);

        return http.build();
    }

    public AccessDeniedHandler accessDeniedHandler() {
        return (request, response, accessDeniedException) -> {
            if (adminDetailService.hasAuthority(AdminRoleEnum.VSTUP)) {
                response.sendRedirect("/vstup");
            }
        };
    }

    public AuthenticationSuccessHandler successHandler() {
        return (request, response, authentication) -> {
            String redirectURL = request.getContextPath();

            // Check roles and redirect
            for (GrantedAuthority auth : authentication.getAuthorities()) {
                String role = auth.getAuthority();

                if (role.equals("ADMIN") || role.equals("SUPERADMIN")) {
                    redirectURL = "/admin";
                    break;
                } else if (role.equals("VSTUP")) {
                    redirectURL = "/vstup";
                    break;
                }
            }

            response.sendRedirect(redirectURL);
        };
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder(14);
    }
}
