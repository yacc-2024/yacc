package org.yacc.glassdemo

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.yacc.glassdemo.liquid.lens
import org.yacc.glassdemo.liquid.vibrancy
import top.yukonga.miuix.kmp.blur.blur
import top.yukonga.miuix.kmp.blur.drawBackdrop
import top.yukonga.miuix.kmp.blur.layerBackdrop
import top.yukonga.miuix.kmp.blur.rememberLayerBackdrop

/**
 * 验证版：用 KernelSU 分支里那套 miuix-blur + AGSL 透镜，
 * 做一个真实的液态玻璃底栏。背后内容由 Backdrop 实时采样，不需要截图。
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { GlassDemo() }
    }
}

private val ACCENT = Color(0xFF4DBDF5)
private val TABS = listOf("主页", "成员", "论坛", "作品", "我的")
private val ICONS = listOf("⌂", "☰", "✦", "▤", "◍")

@Composable
fun GlassDemo() {
    var active by remember { mutableIntStateOf(0) }
    val backdrop = rememberLayerBackdrop()

    Box(Modifier.fillMaxSize().background(Color(0xFFF2F2F5))) {
        // 页面内容：作为 backdrop 的来源层
        Box(Modifier.fillMaxSize().layerBackdrop(backdrop)) {
            LazyColumn(Modifier.fillMaxSize()) {
                item {
                    Column(Modifier.padding(16.dp)) {
                        Text("yacc", fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, color = Color(0xFF16161A))
                        Spacer(Modifier.height(12.dp))
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(130.dp)
                                .clip(RoundedCornerShape(18.dp))
                                .background(
                                    Brush.linearGradient(
                                        listOf(Color(0xFFFF9A76), Color(0xFF8A5CFF), Color(0xFF4DBDF5))
                                    )
                                ),
                            contentAlignment = Alignment.Center
                        ) {
                            Text("反对校园霸凌，人人有责", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                        }
                        Spacer(Modifier.height(14.dp))
                        repeat(8) { i ->
                            Box(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(bottom = 12.dp)
                                    .clip(RoundedCornerShape(18.dp))
                                    .background(Color.White)
                                    .padding(16.dp)
                            ) {
                                Column {
                                    Text("第二季第 ${i + 1} 集", fontWeight = FontWeight.Bold, color = Color(0xFF16161A), fontSize = 15.sp)
                                    Spacer(Modifier.height(6.dp))
                                    Text("按住底栏左右拖动，看透镜里的放大与色散。", color = Color(0xFF6C6C74), fontSize = 13.sp)
                                }
                            }
                        }
                    }
                }
            }
        }

        // 液态玻璃底栏
        Row(
            Modifier
                .align(Alignment.BottomCenter)
                .padding(horizontal = 14.dp)
                .padding(bottom = 18.dp)
                .fillMaxWidth()
                .height(64.dp)
                .drawBackdrop(
                    backdrop = backdrop,
                    shape = { CircleShape },
                    effects = {
                        vibrancy()
                        blur(4.dp.toPx(), 4.dp.toPx())
                        lens(
                            refractionHeight = 24.dp.toPx(),
                            refractionAmount = 24.dp.toPx(),
                            chromaticAberration = 1.6f,
                        )
                    },
                    onDrawSurface = {
                        drawRect(Color(0x8C16161A))
                    },
                ),
            verticalAlignment = Alignment.CenterVertically
        ) {
            TABS.forEachIndexed { i, label ->
                Box(
                    Modifier
                        .weight(1f)
                        .fillMaxHeight(),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(ICONS[i], color = if (i == active) ACCENT else Color(0xB3FFFFFF), fontSize = 20.sp)
                        Spacer(Modifier.height(2.dp))
                        Text(label, color = if (i == active) ACCENT else Color(0xB3FFFFFF), fontSize = 10.sp)
                    }
                }
            }
        }
    }
}
