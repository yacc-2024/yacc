package org.yacc.glassdock

import android.graphics.RuntimeShader
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RenderEffect
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.asComposeRenderEffect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs

/**
 * 最小原生 Demo：真实的液态玻璃折射。
 *
 * 原理：整个界面先被合成到一层，再挂一个 RuntimeShader（AGSL）。
 * 着色器可以直接采样这一层（含底栏、图标、列表），因此能做真实的
 * 放大 / 边缘折射 / 彩边，不需要截图。
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { Demo() }
    }
}

private const val SHADER = """
uniform shader content;
uniform float2 uSize;
uniform float2 uCenter;
uniform float2 uRadius;
uniform float uAmount;

float sdPill(float2 p, float2 hs, float r) {
    float2 q = abs(p) - hs + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

half4 main(float2 p) {
    float rad = min(uRadius.x, uRadius.y);
    float d = sdPill(p - uCenter, uRadius, rad);
    if (d > 0.7) {
        return content.eval(p);
    }
    float2 e = float2(0.5, 0.0);
    float2 n = normalize(float2(
        sdPill(p + e.xy - uCenter, uRadius, rad) - sdPill(p - e.xy - uCenter, uRadius, rad),
        sdPill(p + e.yx - uCenter, uRadius, rad) - sdPill(p - e.yx - uCenter, uRadius, rad)
    ) + 1e-6);

    float t = clamp(-d / (rad * 0.6), 0.0, 1.0);
    float k = pow(1.0 - t, 2.0);

    // 放大
    float2 q = uCenter + (p - uCenter) / mix(1.0, 1.28, uAmount);
    // 折射
    float2 off = -n * k * 9.0 * uAmount;
    // 彩边
    float2 ca = -n * k * 1.6 * uAmount;

    half4 c = half4(
        content.eval(q + off + ca).r,
        content.eval(q + off).g,
        content.eval(q + off - ca).b,
        1.0
    );
    float rim = 1.0 - smoothstep(0.0, 1.8, -d);
    c.rgb = mix(c.rgb, half3(1.0), half(rim * 0.5));
    return c;
}
"""

private val ACCENT = Color(0xFF4DBDF5)
private val CARD = Color.White
private val BG = Color(0xFFF2F2F5)
private val TEXT1 = Color(0xFF16161A)
private val TEXT2 = Color(0xFF6C6C74)

private val TABS = listOf("主页", "成员", "论坛", "作品", "我的")

@Composable
fun Demo() {
    var pressed by remember { mutableStateOf(false) }
    var dragFrac by remember { mutableStateOf<Float?>(null) }
    var active by remember { mutableStateOf(0) }
    var lensAmount by remember { mutableStateOf(0f) }

    val density = LocalDensity.current

    // 让按下 / 松开的放大程度平滑过渡
    LaunchedEffect(pressed) {
        val target = if (pressed) 1f else 0f
        while (abs(lensAmount - target) > 0.002f) {
            lensAmount += (target - lensAmount) * 0.25f
            kotlinx.coroutines.delay(16)
        }
        lensAmount = target
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(BG)) {
        val widthPx = with(density) { maxWidth.toPx() }
        val heightPx = with(density) { maxHeight.toPx() }
        val barH = with(density) { 62.dp.toPx() }
        val gap = with(density) { 14.dp.toPx() }
        val barW = widthPx - gap * 2
        val barTop = heightPx - gap - barH

        val slotW = barW / TABS.size
        val restX = gap + slotW * (active + 0.5f)
        val lensX = restX + (dragFrac ?: 0f) * barW * 0.5f
        val lensW = (slotW * 0.9f) * (1f + 0.5f * lensAmount)
        val lensH = (barH - 12f) * (1f + 0.35f * lensAmount)

        // 整个界面 + 一层着色器
        Box(
            Modifier
                .fillMaxSize()
                .then(
                    if (Build.VERSION.SDK_INT >= 33 && lensAmount > 0.01f) {
                        Modifier.graphicsLayer {
                            val shader = RuntimeShader(SHADER).apply {
                                setFloatUniform("uSize", size.width, size.height)
                                setFloatUniform("uCenter", lensX, barTop + barH / 2f)
                                setFloatUniform("uRadius", lensW / 2f, lensH / 2f)
                                setFloatUniform("uAmount", lensAmount)
                            }
                            renderEffect = RenderEffect
                                .createRuntimeShaderEffect(shader, "content")
                                .asComposeRenderEffect()
                        }
                    } else Modifier
                )
        ) {
            // 内容
            LazyColumn(Modifier.fillMaxSize()) {
                item {
                    Column(Modifier.padding(16.dp)) {
                        Text("yacc", fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, color = TEXT1)
                        Spacer(Modifier.height(12.dp))
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(130.dp)
                                .background(
                                    brush = ShaderBrush(
                                        androidx.compose.ui.graphics.LinearGradient(
                                            0f to Color(0xFFFF9A76),
                                            0.55f to Color(0xFF8A5CFF),
                                            1f to Color(0xFF4DBDF5),
                                        )
                                    ),
                                    shape = RoundedCornerShape(18.dp)
                                ),
                            contentAlignment = Alignment.Center
                        ) {
                            Text("反对校园霸凌，人人有责", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                        }
                        Spacer(Modifier.height(14.dp))
                        repeat(6) { i ->
                            Box(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(bottom = 12.dp)
                                    .background(CARD, RoundedCornerShape(18.dp))
                                    .padding(16.dp)
                            ) {
                                Column {
                                    Text("第二季第 ${i + 1} 集", fontWeight = FontWeight.Bold, color = TEXT1, fontSize = 15.sp)
                                    Spacer(Modifier.height(6.dp))
                                    Text("按住底栏左右拖动，能看到真实的折射与色散。", color = TEXT2, fontSize = 13.sp)
                                }
                            }
                        }
                    }
                }
            }

            // 底栏
            Row(
                Modifier
                    .width(with(density) { barW.toDp() })
                    .height(62.dp)
                    .offset(y = with(density) { barTop.toDp() })
                    .padding(start = 14.dp)
                    .background(Color(0x8C16161A), RoundedCornerShape(31.dp))
                    .pointerInput(Unit) {
                        detectDragGestures(
                            onDragStart = { pressed = true },
                            onDragEnd = { pressed = false; dragFrac = null },
                            onDragCancel = { pressed = false; dragFrac = null },
                            onDrag = { change, amount ->
                                change.consume()
                                val cur = dragFrac ?: 0f
                                dragFrac = (cur + amount.x / (barW * 0.5f)).coerceIn(-0.9f, 0.9f)
                            }
                        )
                    }
                    .pointerInput(Unit) {
                        awaitPointerEventScope {
                            while (true) {
                                val ev = awaitPointerEvent()
                                if (ev.changes.any { it.pressed }) pressed = true
                                else if (pressed) pressed = false
                            }
                        }
                    },
                verticalAlignment = Alignment.CenterVertically
            ) {
                TABS.forEachIndexed { i, label ->
                    Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(
                                if (i == 2) "＋" else label.take(1),
                                color = if (i == active) ACCENT else Color(0xB3FFFFFF),
                                fontSize = 22.sp,
                                fontWeight = FontWeight.Bold
                            )
                            Spacer(Modifier.height(2.dp))
                            Text(
                                label,
                                color = if (i == active) ACCENT else Color(0xB3FFFFFF),
                                fontSize = 10.sp
                            )
                        }
                    }
                }
            }
        }
    }
}
