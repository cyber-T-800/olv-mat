package org.upece.granko.olvmat.controller;

import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.stereotype.Controller;
import org.springframework.ui.ModelMap;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseBody;
import org.upece.granko.olvmat.entity.EventEntity;
import org.upece.granko.olvmat.model.SaleStat;
import org.upece.granko.olvmat.repository.SellEventRepository;
import org.upece.granko.olvmat.service.EventService;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.List;

@Controller
@RequiredArgsConstructor
@RequestMapping("/admin/statistiky")
public class SalesStatsController {

    private static final LocalTime DEFAULT_FROM = LocalTime.of(20, 0);
    private static final LocalTime DEFAULT_TO = LocalTime.of(5, 0);

    private final EventService eventService;
    private final SellEventRepository sellEventRepository;

    @GetMapping
    public String getStatsPage(ModelMap model) {
        EventEntity event = eventService.findSelected().orElseThrow();
        LocalDate datum = event.getDatum() != null ? event.getDatum() : LocalDate.now();

        model.addAttribute("eventName", event.getNazov());
        model.addAttribute("defaultFrom", datum.atTime(DEFAULT_FROM).toString());
        model.addAttribute("defaultTo", datum.plusDays(1).atTime(DEFAULT_TO).toString());
        return "admin/statistiky";
    }

    @GetMapping("/data")
    @ResponseBody
    public List<SaleStat> getSales(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime from,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime to) {
        EventEntity event = eventService.findSelected().orElseThrow();
        return sellEventRepository.findSales(event, from, to);
    }
}
