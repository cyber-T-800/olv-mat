package org.upece.granko.olvmat.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;
import org.upece.granko.olvmat.entity.EventEntity;
import org.upece.granko.olvmat.entity.SellEventEntity;
import org.upece.granko.olvmat.model.SaleStat;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

@Repository
public interface SellEventRepository extends JpaRepository<SellEventEntity, UUID> {

    @Query("""
            select new org.upece.granko.olvmat.model.SaleStat(p.id, p.title, p.type, p.price, s.createdAt)
            from SellEventEntity s join s.product p
            where s.event = :event and s.createdAt >= :from and s.createdAt < :to
            order by s.createdAt
            """)
    List<SaleStat> findSales(@Param("event") EventEntity event,
                             @Param("from") LocalDateTime from,
                             @Param("to") LocalDateTime to);
}
