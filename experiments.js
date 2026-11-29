/*
 * Landing experiments EXP-02 (price in the hero) and EXP-05 (sensor precision section), run as a 2x2
 * factorial design (section 8.2.4 of the report).
 *
 * - Nothing is stored and no event is sent until the visitor accepts the consent notice
 *   (Ley N.° 29733). Without consent the visitor sees the control of both experiments (cell C1).
 * - With consent, an anonymous_id cookie (180 days) is created and each experiment gets its own
 *   hash, so the two assignments are independent.
 * - Events go to window.dataLayer with the common properties of the tracking plan (section 8.2.8).
 *   When window.CLAIR_GA4_ID is set, Google Analytics 4 is loaded and receives the same events.
 * - ?exp02=A|B and ?exp05=A|B force a cell for QA and captures; those events carry forced: true
 *   so the analysis can drop them.
 */
(function () {
    "use strict";

    var CONSENT_KEY = "clair_consent";
    var ID_COOKIE = "clair_anonymous_id";
    var ID_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;
    var SURVEY_DONE_KEY = "clair_trust_survey_done";
    var EXPERIMENTS = ["EXP-02", "EXP-05"];

    window.dataLayer = window.dataLayer || [];

    // ── Identity and assignment ───────────────────────────────────────────
    function readCookie(name) {
        var match = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
        return match ? decodeURIComponent(match[1]) : null;
    }

    function randomId() {
        if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
            var r = (Math.random() * 16) | 0;
            return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
        });
    }

    function anonymousId() {
        var id = readCookie(ID_COOKIE);
        if (!id) {
            id = randomId();
            document.cookie = ID_COOKIE + "=" + encodeURIComponent(id) +
                "; Max-Age=" + ID_MAX_AGE_SECONDS + "; Path=/; SameSite=Lax";
        }
        return id;
    }

    /** FNV-1a 32-bit: deterministic, salted per experiment so assignments stay independent. */
    function hash(text) {
        var h = 0x811c9dc5;
        for (var i = 0; i < text.length; i++) {
            h ^= text.charCodeAt(i);
            h = Math.imul(h, 0x01000193) >>> 0;
        }
        return h;
    }

    function allocate(experimentId, id) {
        return hash(experimentId + ":" + id) % 2 === 0 ? "A" : "B";
    }

    function forcedVariant(experimentId) {
        var param = experimentId.replace("-", "").toLowerCase(); // EXP-02 -> exp02
        var value = new URLSearchParams(window.location.search).get(param);
        return value === "A" || value === "B" ? value : null;
    }

    // ── Events ────────────────────────────────────────────────────────────
    var state = { consent: false, anonymousId: null, variants: { "EXP-02": "A", "EXP-05": "A" }, forced: false };

    function track(name, properties) {
        if (!state.consent) return;
        var event = {
            event: name,
            anonymous_id: state.anonymousId,
            page: "landing",
            language: localStorage.getItem("clair_lang") || "es",
            exp02_variant: state.variants["EXP-02"],
            exp05_variant: state.variants["EXP-05"],
            forced: state.forced,
            timestamp: new Date().toISOString()
        };
        for (var key in properties) {
            if (Object.prototype.hasOwnProperty.call(properties, key)) event[key] = properties[key];
        }
        window.dataLayer.push(event);
        if (typeof window.gtag === "function") window.gtag("event", name, event);
    }

    function trackOnce(storageKey, name, properties) {
        if (!state.consent || (!state.forced && localStorage.getItem(storageKey))) return;
        if (!state.forced) localStorage.setItem(storageKey, "1");
        track(name, properties);
    }

    function loadAnalytics() {
        var measurementId = window.CLAIR_GA4_ID;
        if (!measurementId) return;
        var script = document.createElement("script");
        script.async = true;
        script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(measurementId);
        document.head.appendChild(script);
        window.gtag = function () { window.dataLayer.push(arguments); };
        window.gtag("js", new Date());
        window.gtag("config", measurementId, { send_page_view: true });
    }

    // ── Variants on the page ──────────────────────────────────────────────
    /** EXP-02 treatment: the hero shows the total price (Experiment Card EXP-02). */
    function applyHero(variant) {
        var hero = document.getElementById("inicio");
        var price = document.getElementById("heroPrice");
        if (!hero) return;
        hero.setAttribute("data-exp02-variant", variant);
        if (price) price.hidden = variant !== "B";
    }

    /** EXP-05 treatment: the "¿Qué tan preciso es Clair?" section (Experiment Card EXP-05). */
    function applyPrecision(variant) {
        var section = document.getElementById("precision");
        if (!section) return;
        section.hidden = variant !== "B";
        document.body.setAttribute("data-exp05-variant", variant);
    }

    /** Sends the event once the element has been visible for one second (EV-02, EV-04). */
    function observeVisibleForOneSecond(element, callback) {
        if (!element || !("IntersectionObserver" in window)) return;
        var timer = null;
        var observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (entry.isIntersecting && timer === null) {
                    timer = setTimeout(function () { observer.disconnect(); callback(); }, 1000);
                } else if (!entry.isIntersecting && timer !== null) {
                    clearTimeout(timer);
                    timer = null;
                }
            });
        }, { threshold: 0.5 });
        observer.observe(element);
    }

    // Event names and properties follow the tracking plan of section 8.2.8 (EV-01..EV-07).
    function wireEvents() {
        if (state.variants["EXP-02"] === "B") {
            observeVisibleForOneSecond(document.getElementById("heroPrice"), function () {
                track("pricing_section_viewed", { experiment_id: "EXP-02", variant: "B", location: "hero" });
            });
        }
        document.querySelectorAll('a[href="pricing.html"], a[href^="pricing.html#"]').forEach(function (link) {
            link.addEventListener("click", function () {
                track("pricing_cta_clicked", {
                    experiment_id: "EXP-02",
                    variant: state.variants["EXP-02"],
                    location: link.closest("#inicio") ? "hero" : "pricing_page"
                });
            });
        });
        document.querySelectorAll('a[href^="https://clair-ui.giks.net"]').forEach(function (link) {
            link.addEventListener("click", function () {
                track("signup_cta_clicked", {
                    cta_location: link.closest("header") ? "nav" : link.closest("#inicio") ? "hero" : "body"
                });
            });
        });
        if (state.variants["EXP-05"] === "B") {
            observeVisibleForOneSecond(document.getElementById("precision"), function () {
                track("precision_section_viewed", { experiment_id: "EXP-05", variant: "B" });
            });
        }
        scheduleTrustSurvey();
    }

    // ── Trust survey (M-06), shown to both EXP-05 variants so they can be compared ──
    function scheduleTrustSurvey() {
        var survey = document.getElementById("trustSurvey");
        if (!survey || !state.consent || (!state.forced && localStorage.getItem(SURVEY_DONE_KEY))) return;
        var shown = false;
        function show(trigger) {
            if (shown) return;
            shown = true;
            window.removeEventListener("scroll", onScroll);
            survey.hidden = false;
            track("trust_survey_shown", { experiment_id: "EXP-05", variant: state.variants["EXP-05"], trigger: trigger });
        }
        function onScroll() {
            var max = document.documentElement.scrollHeight - window.innerHeight;
            if (max > 0 && window.scrollY / max >= 0.5) show("scroll_50");
        }
        window.addEventListener("scroll", onScroll, { passive: true });
        setTimeout(function () { show("time_30s"); }, 30000);

        survey.querySelectorAll("[data-score]").forEach(function (button) {
            button.addEventListener("click", function () {
                var score = Number(button.getAttribute("data-score"));
                if (!state.forced) localStorage.setItem(SURVEY_DONE_KEY, "1");
                track("trust_survey_answered", { experiment_id: "EXP-05", variant: state.variants["EXP-05"], score: score });
                survey.querySelector(".trust-survey__question").hidden = true;
                survey.querySelector(".trust-survey__thanks").hidden = false;
            });
        });
        var dismiss = survey.querySelector(".trust-survey__close");
        if (dismiss) dismiss.addEventListener("click", function () { survey.hidden = true; });
    }

    // ── Consent ───────────────────────────────────────────────────────────
    function start() {
        state.consent = localStorage.getItem(CONSENT_KEY) === "granted";
        if (state.consent) {
            state.anonymousId = anonymousId();
            EXPERIMENTS.forEach(function (id) {
                var forced = forcedVariant(id);
                if (forced) state.forced = true;
                state.variants[id] = forced || allocate(id, state.anonymousId);
            });
            loadAnalytics();
        }
        applyHero(state.variants["EXP-02"]);
        applyPrecision(state.variants["EXP-05"]);
        if (window.clairI18n) window.clairI18n.apply();
        if (state.consent) {
            EXPERIMENTS.forEach(function (id) {
                trackOnce("clair_exposure_" + id, "experiment_exposure", { experiment_id: id, variant: state.variants[id] });
            });
            wireEvents();
        }
        window.clairExperiments = { variants: state.variants, consent: state.consent, anonymousId: state.anonymousId };
    }

    function showConsentBanner() {
        var banner = document.getElementById("consentBanner");
        if (!banner) { start(); return; }
        banner.hidden = false;
        banner.querySelector("[data-consent='granted']").addEventListener("click", function () {
            localStorage.setItem(CONSENT_KEY, "granted");
            banner.hidden = true;
            start();
        });
        banner.querySelector("[data-consent='denied']").addEventListener("click", function () {
            localStorage.setItem(CONSENT_KEY, "denied");
            banner.hidden = true;
        });
        start(); // control (C1) until the visitor decides
    }

    function init() {
        if (localStorage.getItem(CONSENT_KEY)) start();
        else showConsentBanner();
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
})();
