package org.yacc.glassdemo

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yacc.glassdemo.ui.*
import top.yukonga.miuix.kmp.blur.layerBackdrop
import top.yukonga.miuix.kmp.blur.rememberLayerBackdrop
import top.yukonga.miuix.kmp.theme.LocalContentColor
import top.yukonga.miuix.kmp.theme.MiuixTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val dark = isDarkMode()
            MiuixTheme {
                CompositionLocalProvider(LocalPalette provides if (dark) DarkPalette else LightPalette) {
                    App()
                }
            }
        }
    }
}

@Composable
private fun isDarkMode(): Boolean {
    // 跟随系统深浅色
    val uiMode = LocalConfiguration.current.uiMode
    return (uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK) ==
        android.content.res.Configuration.UI_MODE_NIGHT_YES
}

private val TABS = listOf("主页", "成员", "论坛", "作品", "我的")

@Composable
fun App() {
    var tab by remember { mutableIntStateOf(0) }
    var sub by remember { mutableStateOf<String?>(null) }
    val backdrop = rememberLayerBackdrop()
    val p = palette()

    Box(Modifier.fillMaxSize().background(p.bg)) {
        // 五个页面共享同一层 backdrop 来源
        Box(
            Modifier
                .fillMaxSize()
                .background(p.bg)
                .layerBackdrop(backdrop)
                .statusBarsPadding(),
        ) {
            if (sub != null) {
                SubPage(sub!!) { sub = null }
            } else {
                when (tab) {
                    0 -> HomeScreen()
                    1 -> MembersScreen()
                    2 -> ForumScreen()
                    3 -> WorksScreen()
                    else -> MeScreen { sub = it }
                }
            }
        }

        if (sub == null) FloatingBottomBar(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(horizontal = 14.dp)
                .padding(bottom = 14.dp),
            selectedIndex = { tab },
            onSelected = { tab = it },
            backdrop = backdrop,
            tabsCount = TABS.size,
        ) {
            TABS.forEachIndexed { i, label ->
                FloatingBottomBarItem(onClick = { tab = i }) {
                    Text(
                        text = if (i == 2 && tab == 2) "＋" else label.take(1),
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Bold,
                        color = LocalContentColor.current,
                    )
                    Text(
                        text = label,
                        fontSize = 11.sp,
                        maxLines = 1,
                        color = LocalContentColor.current,
                    )
                }
            }
        }
    }
}
