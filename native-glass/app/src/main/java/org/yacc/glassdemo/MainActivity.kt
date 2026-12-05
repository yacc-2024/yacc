package org.yacc.glassdemo

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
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
import kotlin.math.roundToInt
import org.yacc.glassdemo.liquid.lens
import org.yacc.glassdemo.liquid.vibrancy
import top.yukonga.miuix.kmp.blur.blur
import top.yukonga.miuix.kmp.blur.drawBackdrop
import top.yukonga.miuix.kmp.blur.isRuntimeShaderSupported
import top.yukonga.miuix.kmp.blur.layerBackdrop
import top.yukonga.miuix.kmp.blur.rememberLayerBackdrop

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { App() }
    }
}

private val ACCENT = Color(0xFF4DBDF5)
private val BG = Color(0xFFF2F2F5)
private val CARD = Color.White
private val T1 = Color(0xFF16161A)
private val T2 = Color(0xFF6C6C74)

private val TABS = listOf("主页", "成员", "论坛", "作品", "我的")

private data class Post(val author: String, val time: String, val title: String, val body: String, val likes: Int)

private val POSTS = listOf(
    Post("就处", "6 天前", "第二季第三集已上线", "第三集已经在 B 站发布，欢迎去看，也欢迎转发给需要的人。", 12),
    Post("ovo", "1 天前", "这周暂停拍摄", "期中考试周，本周不安排拍摄，下周三恢复。", 5),
    Post("阿青", "3 天前", "换场地通知", "之后的拍摄改到教学楼后的小操场，从东门进。", 3),
    Post("小满", "5 天前", "关于我们", "YACC 创作组，北师大天津静海实验学校出品。我们拍短片，是为了让沉默被看见。", 21),
    Post("山海", "1 周前", "招募演员", "下一集需要一个配角和三个群演，有意向的在评论区报名。", 8),
)

@Composable
fun App() {
    var tab by remember { mutableIntStateOf(0) }
    var taps by remember { mutableIntStateOf(0) }   // 用来确认点击是否生效
    val backdrop = rememberLayerBackdrop()
    val shaderOk = remember { runCatching { isRuntimeShaderSupported() }.getOrDefault(false) }

    Box(Modifier.fillMaxSize().background(BG)) {
        // 可滚动内容：只有它参与 backdrop
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .layerBackdrop(backdrop),
            contentPadding = PaddingValues(bottom = 110.dp),
        ) {
            item {
                Column(Modifier.padding(horizontal = 16.dp)) {
                    Spacer(Modifier.height(20.dp))
                    Text("yacc", fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, color = T1)
                    Text("YACC 创作组 · 北京师范大学天津静海实验学校", fontSize = 12.sp, color = T2)
                    Spacer(Modifier.height(14.dp))
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .height(140.dp)
                            .clip(RoundedCornerShape(20.dp))
                            .background(
                                Brush.linearGradient(
                                    listOf(Color(0xFFFF9A76), Color(0xFF8A5CFF), Color(0xFF4DBDF5))
                                )
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            "反对校园霸凌，人人有责",
                            color = Color.White,
                            fontWeight = FontWeight.Bold,
                            fontSize = 21.sp,
                        )
                    }
                    Spacer(Modifier.height(16.dp))
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(18.dp))
                            .background(CARD)
                            .clickable { taps++ }
                            .padding(16.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text("点我测试：点击 $taps 次", color = T2, fontSize = 13.sp)
                        Text("当前：${TABS[tab]}", color = ACCENT, fontSize = 13.sp)
                    }
                    Spacer(Modifier.height(16.dp))
                }
            }

            items(POSTS) { p ->
                Column(
                    Modifier
                        .padding(horizontal = 16.dp)
                        .padding(bottom = 12.dp)
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(18.dp))
                        .background(CARD)
                        .padding(16.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier
                                .size(34.dp)
                                .clip(CircleShape)
                                .background(ACCENT.copy(alpha = 0.25f)),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(p.author.take(1), color = ACCENT, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        }
                        Spacer(Modifier.width(10.dp))
                        Column {
                            Text(p.author, color = T1, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            Text(p.time, color = T2, fontSize = 11.sp)
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Text(p.title, color = T1, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    Spacer(Modifier.height(6.dp))
                    Text(p.body, color = T2, fontSize = 13.sp, lineHeight = 19.sp)
                    Spacer(Modifier.height(10.dp))
                    Text("赞 ${p.likes}    评论", color = T2, fontSize = 12.sp)
                }
            }
        }

        // 底栏：照 LiquidBottomTabs 的参数
        // 容器 64dp，内层玻璃 56dp（四周留 4dp），指示器 = 整格宽 × 56dp，按下整体等比放大
        var barWidth by remember { mutableFloatStateOf(0f) }
        var pressed by remember { mutableStateOf(false) }
        var dragPx by remember { mutableFloatStateOf(0f) }
        val density = androidx.compose.ui.platform.LocalDensity.current
        val padPx = with(density) { 4.dp.toPx() }
        val slot = if (barWidth > 0f) (barWidth - padPx * 2) / TABS.size else 0f
        val baseCenter = padPx + slot * (tab + 0.5f)

        val grow by animateFloatAsState(
            targetValue = if (pressed) 1f else 0f,
            animationSpec = spring(dampingRatio = 0.55f, stiffness = 480f),
            label = "grow",
        )
        val centerX by animateFloatAsState(
            targetValue = baseCenter + dragPx,
            animationSpec = spring(dampingRatio = 0.6f, stiffness = 320f),
            label = "center",
        )

        Box(
            Modifier
                .align(Alignment.BottomCenter)
                .padding(horizontal = 18.dp)
                .padding(bottom = 18.dp)
                .fillMaxWidth()
                .height(64.dp)
                .graphicsLayer {
                    // 整条底栏轻微放大，模拟容器整体缩放
                    val s = 1f + 0.03f * grow
                    scaleX = s
                    scaleY = s
                }
                .onGloballyPositioned { barWidth = it.size.width.toFloat() }
        ) {
            // 容器：8dp 模糊 + 1.5 饱和 + 24dp 折射的玻璃
            Row(
                Modifier
                    .fillMaxSize()
                    .then(
                        if (shaderOk) {
                            Modifier.drawBackdrop(
                                backdrop = backdrop,
                                shape = { CircleShape },
                                effects = {
                                    vibrancy()
                                    blur(8.dp.toPx(), 8.dp.toPx())
                                    lens(
                                        refractionHeight = 24.dp.toPx(),
                                        refractionAmount = 24.dp.toPx(),
                                        depthEffect = true,
                                    )
                                },
                                onDrawSurface = { drawRect(Color(0x991A1A1F)) },
                            )
                        } else {
                            Modifier.background(Color(0xE61A1A1F), CircleShape)
                        }
                    ),
                verticalAlignment = Alignment.CenterVertically,
            ) { }

            // 指示器：整格宽 × 56dp 的透明玻璃，按下等比放大并出现透镜折射
            if (slot > 0f) {
                val indW = slot
                val indH = with(density) { 56.dp.toPx() }
                val scale = 1f + 0.16f * grow
                Box(
                    Modifier
                        .offset {
                            IntOffset(
                                (centerX - indW / 2f).roundToInt(),
                                ((64.dp.toPx() - indH) / 2f).roundToInt(),
                            )
                        }
                        .size(with(density) { indW.toDp() }, 56.dp)
                        .graphicsLayer {
                            scaleX = scale
                            scaleY = scale
                            transformOrigin = androidx.compose.ui.graphics.TransformOrigin(0.5f, 0.5f)
                        }
                        .then(
                            if (shaderOk) {
                                Modifier.drawBackdrop(
                                    backdrop = backdrop,
                                    shape = { CircleShape },
                                    effects = {
                                        // 指示器只有透镜，没有模糊与饱和（忠于原版）
                                        lens(
                                            refractionHeight = 10.dp.toPx(),
                                            refractionAmount = 14.dp.toPx(),
                                            chromaticAberration = 0.25f,
                                        )
                                    },
                                    onDrawSurface = {
                                        // 静止时是淡淡的暗色遮罩，按下变透明
                                        drawRect(
                                            Color.Black.copy(alpha = 0.10f * (1f - grow)),
                                        )
                                    },
                                )
                            } else {
                                Modifier.background(
                                    Color.White.copy(alpha = 0.16f),
                                    CircleShape,
                                )
                            }
                        )
                )
            }

            // 图标层
            Row(
                Modifier
                    .fillMaxSize()
                    .pointerInput(Unit) {
                        detectDragGestures(
                            onDragStart = { pressed = true },
                            onDragEnd = {
                                pressed = false
                                if (slot > 0f) {
                                    val target = ((baseCenter + dragPx - padPx) / slot)
                                        .toInt().coerceIn(0, TABS.size - 1)
                                    tab = target
                                }
                                dragPx = 0f
                            },
                            onDragCancel = { pressed = false; dragPx = 0f },
                            onDrag = { change, amount ->
                                change.consume()
                                pressed = true
                                dragPx += amount.x
                            },
                        )
                    },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TABS.forEachIndexed { i, label ->
                    Box(
                        Modifier
                            .weight(1f)
                            .fillMaxHeight()
                            .clickable { tab = i },
                        contentAlignment = Alignment.Center,
                    ) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                if (i == 2 && tab == 2) "＋" else label.take(1),
                                color = if (i == tab) ACCENT else Color(0xB3FFFFFF),
                                fontSize = 20.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(label, color = if (i == tab) ACCENT else Color(0xB3FFFFFF), fontSize = 10.sp)
                        }
                    }
                }
            }
        }
    }
}

// build trigger 2026-12-06
