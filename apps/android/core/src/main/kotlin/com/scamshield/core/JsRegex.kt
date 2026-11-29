package com.scamshield.core

import java.util.regex.Pattern

// JavaScript-compatible regular expressions for the port of packages/core.
//
// The TS rules are written for JavaScript's regex engine. Java's engine on the JVM and ICU's engine on
// Android differ from it (and from each other) in small ways that would change what a rule matches:
//   - \d \w \s \b are ASCII in JS (\s = JS whitespace). ICU (Android) makes \d \w \b Unicode-aware.
//   - "$" in JS (no m flag) is the end of input only; Java's "$" also matches before a final line break.
//   - "." in JS excludes \n \r    ; Java also excludes \u0085.
//   - JS /i is Unicode-aware; Java's CASE_INSENSITIVE alone is ASCII-only.
//   - Java treats "[" and "&&" inside a character class specially; JS treats them literally.
// jsRegex() rewrites a JS source into an explicit, engine-neutral Java pattern, so the same source
// string behaves the same in TS, in JVM unit tests and on the phone. Keep regex sources copied verbatim
// from the TS files and always build them through jsRegex().

private const val WORD = "A-Za-z0-9_"
private const val JS_SPACE = "\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF"
private const val BOUNDARY = "(?:(?<=[$WORD])(?![$WORD])|(?<![$WORD])(?=[$WORD]))"
private const val NOT_BOUNDARY = "(?:(?<=[$WORD])(?=[$WORD])|(?<![$WORD])(?![$WORD]))"

/** The set of characters JS String.prototype.trim() removes. */
internal fun isJsSpace(c: Char): Boolean = when (c) {
    '\t', '\n', '\u000B', '\u000C', '\r', ' ', ' ', ' ', ' ', ' ', ' ', ' ', '　', '﻿' -> true
    else -> c in ' '..' '
}

internal fun String.jsTrim(): String = trim(::isJsSpace)
internal fun String.jsTrimStart(): String = trimStart(::isJsSpace)
internal fun String.jsTrimEnd(): String = trimEnd(::isJsSpace)

/** Translate a JavaScript regex source to an equivalent java.util.regex source. */
fun translateJsRegex(source: String): String {
    val out = StringBuilder(source.length + 32)
    var inClass = false
    var i = 0
    while (i < source.length) {
        val c = source[i]
        if (c == '\\' && i + 1 < source.length) {
            val n = source[i + 1]
            val dashNext = inClass && i + 2 < source.length && source[i + 2] == '-' && i + 3 < source.length && source[i + 3] != ']'
            if (inClass) {
                when (n) {
                    'd' -> out.append("0-9")
                    'w' -> out.append(WORD)
                    's' -> out.append(JS_SPACE)
                    'D', 'W', 'S' -> error("Negated shorthand \\$n inside a class is not supported: $source")
                    else -> out.append(c).append(n)
                }
                // "[\s-x]" is a literal dash in JS; after an expansion Java would read a range.
                if (n in "dws" && dashNext) { out.append("\\-"); i += 3; continue }
            } else {
                when (n) {
                    'd' -> out.append("[0-9]")
                    'D' -> out.append("[^0-9]")
                    'w' -> out.append("[$WORD]")
                    'W' -> out.append("[^$WORD]")
                    's' -> out.append("[$JS_SPACE]")
                    'S' -> out.append("[^$JS_SPACE]")
                    'b' -> out.append(BOUNDARY)
                    'B' -> out.append(NOT_BOUNDARY)
                    else -> out.append(c).append(n)
                }
            }
            i += 2
            continue
        }
        if (inClass) {
            when (c) {
                ']' -> { inClass = false; out.append(c) }
                '[' -> out.append("\\[")
                '&' -> out.append("\\&")
                else -> out.append(c)
            }
        } else {
            when (c) {
                '[' -> {
                    inClass = true
                    out.append(c)
                    // a leading "^" and a leading "]" keep their JS meaning
                    if (i + 1 < source.length && source[i + 1] == '^') { out.append('^'); i++ }
                }
                '.' -> out.append("[^\\n\\r\\u2028\\u2029]")
                '$' -> out.append("\\z")
                else -> out.append(c)
            }
        }
        i++
    }
    return out.toString()
}

/** Build a Kotlin Regex from a JS regex source and JS flags ("g" and "u" need no translation). */
fun jsRegex(source: String, flags: String = ""): Regex {
    var f = 0
    if ('i' in flags) f = f or Pattern.CASE_INSENSITIVE or Pattern.UNICODE_CASE
    require('m' !in flags && 's' !in flags && 'y' !in flags) { "unsupported JS flags: $flags" }
    return Pattern.compile(translateJsRegex(source), f).toRegex()
}

/** JS escapeRe: s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"). */
fun escapeRe(s: String): String {
    val sb = StringBuilder(s.length + 8)
    for (c in s) {
        if (c in ".*+?^\${}()|[]\\") sb.append('\\')
        sb.append(c)
    }
    return sb.toString()
}

/** JS RegExp.prototype.test for a non-global regex. */
internal fun Regex.test(s: CharSequence): Boolean = containsMatchIn(s)

/** JS String.prototype.replace with a global regex and a callback. */
internal fun String.jsReplaceAll(re: Regex, fn: (MatchResult) -> String): String = re.replace(this) { fn(it) }

/** JS String.prototype.replace with a global regex and a literal replacement (no $-patterns). */
internal fun String.jsReplaceAll(re: Regex, literal: String): String = re.replace(this) { literal }

/** JS String.prototype.replace with a NON-global regex: first match only. */
internal fun String.jsReplaceFirst(re: Regex, literal: String): String {
    val m = re.find(this) ?: return this
    return substring(0, m.range.first) + literal + substring(m.range.last + 1)
}

/** JS String.prototype.search. */
internal fun String.jsSearch(re: Regex): Int = re.find(this)?.range?.first ?: -1

/** JS m[i]: the group's text, or null when the group did not take part or does not exist. */
internal fun MatchResult.group(i: Int): String? = if (i < groups.size) groups[i]?.value else null

/** Index of the match start, end exclusive. */
internal val MatchResult.start: Int get() = range.first
internal val MatchResult.end: Int get() = range.last + 1

/** JS Math.round (half up, towards +infinity). */
internal fun jsRound(x: Double): Long = kotlin.math.floor(x + 0.5).toLong()

/** JS Number(x.toFixed(2)): round half up on the exact binary value. */
internal fun toFixed2(x: Double): Double =
    java.math.BigDecimal(x).setScale(2, java.math.RoundingMode.HALF_UP).toDouble()
