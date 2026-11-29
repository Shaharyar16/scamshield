package com.scamshield.core

// Port of packages/core/src/linkLists.ts.

/** Top-level domains often used by scam sites. */
val SUSPICIOUS_TLDS: List<String> = listOf(".top", ".xyz", ".site", ".click", ".info", ".live", ".buzz", ".online", ".shop", ".icu", ".cyou", ".rest", ".monster")

/** URL shorteners (hide the real destination). */
val SHORTENERS: List<String> = listOf("bit.ly", "tinyurl.com", "t.ly", "cutt.ly", "is.gd", "rb.gy", "shorturl.at", "tiny.cc", "s.id")
