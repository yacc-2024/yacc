package org.yacc.glassdemo.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.ui.graphics.Color

/** 与主站一致的配色 token */
data class Palette(
    val bg: Color,
    val surface: Color,
    val surfaceAlt: Color,
    val text: Color,
    val text2: Color,
    val line: Color,
    val accent: Color,
    val barSurface: Color,
    val tabInactive: Color,
)

val LightPalette = Palette(
    bg = Color(0xFFF2F2F5),
    surface = Color(0xFFFFFFFF),
    surfaceAlt = Color(0xFFF7F7FA),
    text = Color(0xFF16161A),
    text2 = Color(0xFF6C6C74),
    line = Color(0x11000000),
    accent = Color(0xFF4DBDF5),
    barSurface = Color(0xFFE8E8EE),
    tabInactive = Color(0xFF5B5B63),
)

val DarkPalette = Palette(
    bg = Color(0xFF0E0E11),
    surface = Color(0xFF1A1A1F),
    surfaceAlt = Color(0xFF232329),
    text = Color(0xFFEDEDF0),
    text2 = Color(0xFF9A9AA3),
    line = Color(0x14FFFFFF),
    accent = Color(0xFF4DBDF5),
    barSurface = Color(0xFF2C2C34),
    tabInactive = Color(0xFFB4B4BC),
)

val LocalPalette = staticCompositionLocalOf { LightPalette }

@Composable
@ReadOnlyComposable
fun palette(): Palette = LocalPalette.current

@Composable
fun useDark(): Boolean = isSystemInDarkTheme()
