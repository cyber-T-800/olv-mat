package org.upece.granko.olvmat.model;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

public record SaleStat(UUID productId, String title, String type, BigDecimal price, LocalDateTime createdAt) {
}
