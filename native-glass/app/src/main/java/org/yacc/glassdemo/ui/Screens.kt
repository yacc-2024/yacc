package org.yacc.glassdemo.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/* ---------------- 通用 ---------------- */

@Composable
fun SectionTitle(text: String) {
    val p = palette()
    Text(
        text,
        color = p.text,
        fontSize = 22.sp,
        fontWeight = FontWeight.ExtraBold,
        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
    )
}

@Composable
fun CardBox(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val p = palette()
    Column(
        modifier
            .padding(horizontal = 16.dp)
            .padding(bottom = 12.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(p.surface)
            .padding(16.dp),
        content = content,
    )
}

@Composable
fun AvatarCircle(name: String, size: Int = 34) {
    val p = palette()
    Box(
        Modifier.size(size.dp).clip(CircleShape).background(p.accent.copy(alpha = 0.22f)),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            name.take(1),
            color = p.accent,
            fontWeight = FontWeight.Bold,
            fontSize = (size * 0.4).sp,
        )
    }
}

/* ---------------- 主页 ---------------- */

private data class Notice(val title: String, val body: String, val date: String)

private val NOTICES = listOf(
    Notice("第二季第三集已上线", "第三集已经在 B 站发布，欢迎去看，也欢迎转发给需要的人。", "6 天前"),
    Notice("这周暂停拍摄", "期中考试周，本周不安排拍摄，下周三恢复。", "1 天前"),
    Notice("换场地通知", "之后的拍摄改到教学楼后的小操场，从东门进。", "3 天前"),
)

@Composable
fun HomeScreen() {
    val p = palette()
    LazyColumn(contentPadding = PaddingValues(bottom = 190.dp)) {
        item {
            Column(Modifier.padding(horizontal = 16.dp)) {
                Spacer(Modifier.height(18.dp))
                Text("yacc", fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, color = p.text)
                Text(
                    "YACC 创作组 · 北京师范大学天津静海实验学校",
                    fontSize = 12.sp,
                    color = p.text2,
                )
                Spacer(Modifier.height(14.dp))
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(150.dp)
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
                Spacer(Modifier.height(10.dp))
            }
        }
        items(NOTICES) { n ->
            CardBox {
                Text(n.title, color = p.text, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Spacer(Modifier.height(6.dp))
                Text(n.body, color = p.text2, fontSize = 13.sp, lineHeight = 19.sp)
                Spacer(Modifier.height(8.dp))
                Text(n.date, color = p.text2, fontSize = 11.sp)
            }
        }
        item { SectionTitle("最近作品") }
        item {
            CardBox {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    repeat(3) { i ->
                        Box(
                            Modifier
                                .weight(1f)
                                .height(90.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(
                                    Brush.linearGradient(
                                        listOf(
                                            Color(0xFF2B2D42).copy(alpha = 0.9f),
                                            Color(0xFF8D99AE).copy(alpha = 0.9f),
                                        )
                                    )
                                ),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("第 ${i + 1} 集", color = Color.White, fontSize = 12.sp)
                        }
                    }
                }
            }
        }
    }
}

/* ---------------- 成员 ---------------- */

private data class Member(val name: String, val role: String, val season: String)

private val MEMBERS = listOf(
    Member("就处", "导演", "第二季"),
    Member("ovo", "摄影", "第二季"),
    Member("阿青", "剪辑", "第二季"),
    Member("小满", "演员", "第一季"),
    Member("山海", "编剧", "第一季"),
    Member("木木", "配乐", "第二季"),
)

@Composable
fun MembersScreen() {
    val p = palette()
    LazyColumn(contentPadding = PaddingValues(bottom = 190.dp)) {
        item { SectionTitle("成员") }
        items(MEMBERS.chunked(2)) { row ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                row.forEach { m ->
                    Column(
                        Modifier
                            .weight(1f)
                            .padding(end = 6.dp, bottom = 12.dp)
                            .clip(RoundedCornerShape(18.dp))
                            .background(p.surface)
                            .padding(14.dp),
                    ) {
                        AvatarCircle(m.name, 44)
                        Spacer(Modifier.height(10.dp))
                        Text(m.name, color = p.text, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                        Text("${m.role} · ${m.season}", color = p.text2, fontSize = 12.sp)
                    }
                }
                if (row.size == 1) Spacer(Modifier.weight(1f).padding(start = 6.dp))
            }
        }
    }
}

/* ---------------- 论坛 ---------------- */

private data class Post(
    val author: String,
    val badge: String,
    val time: String,
    val title: String,
    val body: String,
    val likes: Int,
    val comments: Int,
)

private val POSTS = listOf(
    Post("就处", "剧组成员", "6 天前", "第二季第三集已上线", "第三集已经在 B 站发布，欢迎去看，也欢迎转发给需要的人。", 12, 4),
    Post("ovo", "管理员", "1 天前", "这周暂停拍摄", "期中考试周，本周不安排拍摄，下周三恢复。", 5, 2),
    Post("阿青", "认证成员", "3 天前", "换场地通知", "之后的拍摄改到教学楼后的小操场，从东门进。", 3, 1),
    Post("小满", "剧组成员", "5 天前", "关于我们", "YACC 创作组，北师大天津静海实验学校出品。我们拍短片，是为了让沉默被看见。", 21, 9),
)

@Composable
fun ForumScreen() {
    val p = palette()
    LazyColumn(contentPadding = PaddingValues(bottom = 190.dp)) {
        item { SectionTitle("论坛") }
        items(POSTS) { post ->
            CardBox {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AvatarCircle(post.author)
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(post.author, color = p.text, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        Text(post.time, color = p.text2, fontSize = 11.sp)
                    }
                    Box(
                        Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(p.accent.copy(alpha = 0.16f))
                            .padding(horizontal = 8.dp, vertical = 3.dp),
                    ) {
                        Text(post.badge, color = p.accent, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                    }
                }
                Spacer(Modifier.height(10.dp))
                Text(post.title, color = p.text, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Spacer(Modifier.height(6.dp))
                Text(
                    post.body,
                    color = p.text2,
                    fontSize = 13.sp,
                    lineHeight = 19.sp,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(10.dp))
                Text("♥ ${post.likes}    评论 ${post.comments}", color = p.text2, fontSize = 12.sp)
            }
        }
    }
}

/* ---------------- 作品 ---------------- */

private data class Work(val title: String, val ep: String, val views: String)

private val WORKS = listOf(
    Work("第二季第三集", "第 3 集 · 12:30", "1.2 万播放"),
    Work("第二季第二集", "第 2 集 · 10:05", "9863 播放"),
    Work("第二季第一集", "第 1 集 · 11:20", "1.5 万播放"),
    Work("第一季合集", "第 1–8 集", "3.1 万播放"),
)

@Composable
fun WorksScreen() {
    val p = palette()
    LazyColumn(contentPadding = PaddingValues(bottom = 190.dp)) {
        item { SectionTitle("作品") }
        items(WORKS) { w ->
            CardBox {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(150.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(
                            Brush.linearGradient(
                                listOf(Color(0xFF2B2D42), Color(0xFF8D99AE))
                            )
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        Modifier
                            .size(46.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.85f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text("▶", color = Color(0xFF16161A), fontSize = 16.sp)
                    }
                }
                Spacer(Modifier.height(10.dp))
                Text(w.title, color = p.text, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Text("${w.ep} · ${w.views}", color = p.text2, fontSize = 12.sp)
            }
        }
    }
}

/* ---------------- 我的 ---------------- */

@Composable
private fun MeRow(title: String, value: String = "", onClick: () -> Unit = {}) {
    val p = palette()
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 15.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, color = p.text, fontSize = 15.sp, modifier = Modifier.weight(1f))
        if (value.isNotEmpty()) Text(value, color = p.text2, fontSize = 13.sp)
        Spacer(Modifier.width(6.dp))
        Text("›", color = p.text2, fontSize = 18.sp)
    }
}

@Composable
fun MeScreen(onOpen: (String) -> Unit = {}) {
    val p = palette()
    LazyColumn(contentPadding = PaddingValues(bottom = 190.dp)) {
        item {
            // 头部
            Row(
                Modifier.fillMaxWidth().padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                AvatarCircle("王", 60)
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text("王同学", color = p.text, fontWeight = FontWeight.Bold, fontSize = 19.sp)
                    Spacer(Modifier.height(2.dp))
                    Text("ID 11201", color = p.text2, fontSize = 12.sp)
                    Spacer(Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(
                            Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(p.accent.copy(alpha = 0.16f))
                                .padding(horizontal = 8.dp, vertical = 3.dp),
                        ) {
                            Text("剧组成员", color = p.accent, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        }
                        Box(
                            Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(p.accent.copy(alpha = 0.16f))
                                .padding(horizontal = 8.dp, vertical = 3.dp),
                        ) {
                            Text("第二季", color = p.accent, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }

        // 数据卡片
        item {
            Row(
                Modifier
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 14.dp)
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(p.surface)
                    .padding(vertical = 16.dp),
            ) {
                listOf("120" to "积分", "3" to "等级", "18" to "访客").forEach { (v, k) ->
                    Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(v, color = p.text, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
                        Text(k, color = p.text2, fontSize = 11.sp)
                    }
                }
            }
        }

        item { MeSection("消息与内容", listOf("消息" to "2", "我的收藏" to "", "观看历史" to "", "积分商城" to "")) { } }
        item { MeSection("设置", listOf("账号设置" to "", "外观" to "", "隐私设置" to ""), onOpen) }
        item { MeSection("关于", listOf("版本与更新日志" to "1.1.7", "管理中心" to "")) { } }

        item {
            Spacer(Modifier.height(40.dp))
            Text(
                "© 2026 YACC · 北京师范大学天津静海实验学校",
                color = p.text2,
                fontSize = 11.sp,
                modifier = Modifier.fillMaxWidth().padding(vertical = 20.dp),
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            )
        }
    }
}

@Composable
private fun MeSection(
    title: String,
    items: List<Pair<String, String>>,
    onOpen: (String) -> Unit = {},
) {
    val p = palette()
    Column(Modifier.padding(bottom = 14.dp)) {
        Text(
            title,
            color = p.text2,
            fontSize = 12.sp,
            modifier = Modifier.padding(start = 28.dp, bottom = 6.dp),
        )
        Column(
            Modifier
                .padding(horizontal = 16.dp)
                .clip(RoundedCornerShape(18.dp))
                .background(p.surface),
        ) {
            items.forEachIndexed { i, (label, value) ->
                MeRow(label, value) { onOpen(label) }
                if (i != items.lastIndex) {
                    Box(Modifier.padding(start = 16.dp).fillMaxWidth().height(1.dp).background(p.line))
                }
            }
        }
    }
}

/* ---------------- 子页面 ---------------- */

@Composable
private fun SubHeader(title: String, onBack: () -> Unit) {
    val p = palette()
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            "‹",
            color = p.accent,
            fontSize = 26.sp,
            modifier = Modifier
                .clip(RoundedCornerShape(999.dp))
                .clickable(onClick = onBack)
                .padding(horizontal = 12.dp, vertical = 2.dp),
        )
        Text(title, color = p.text, fontSize = 18.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun SwitchRow(title: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    val p = palette()
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, color = p.text, fontSize = 15.sp, modifier = Modifier.weight(1f))
        androidx.compose.material3.Switch(checked = checked, onCheckedChange = onChange)
    }
}

@Composable
private fun SliderRow(title: String, value: Float, onChange: (Float) -> Unit) {
    val p = palette()
    Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
        Row {
            Text(title, color = p.text, fontSize = 15.sp, modifier = Modifier.weight(1f))
            Text("${(value * 100).toInt()}%", color = p.text2, fontSize = 13.sp)
        }
        androidx.compose.material3.Slider(value = value, onValueChange = onChange)
    }
}

@Composable
private fun ChipRow(options: List<String>, selected: Int, onSelect: (Int) -> Unit) {
    val p = palette()
    Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
        options.forEachIndexed { i, label ->
            Box(
                Modifier
                    .padding(end = 8.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(if (i == selected) p.accent else p.surfaceAlt)
                    .clickable { onSelect(i) }
                    .padding(horizontal = 14.dp, vertical = 7.dp),
            ) {
                Text(label, color = if (i == selected) Color.White else p.text, fontSize = 13.sp)
            }
        }
    }
}

@Composable
fun SubPage(key: String, onBack: () -> Unit) {
    val p = palette()
    var darkMode by remember(key) { mutableStateOf(0) }
    var blur by remember(key) { mutableStateOf(0.6f) }
    var v1 by remember(key) { mutableStateOf(true) }
    var v2 by remember(key) { mutableStateOf(false) }
    var v3 by remember(key) { mutableStateOf(true) }

    var dragAcc by remember(key) { mutableFloatStateOf(0f) }

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
        SubHeader(key, onBack)
        Box(
            Modifier
                .fillMaxHeight()
                .width(28.dp)
                .align(Alignment.Start)
                .pointerInput(key) {
                    detectHorizontalDragGestures(
                        onDragEnd = {
                            if (dragAcc > 60f) onBack()
                            dragAcc = 0f
                        },
                        onDragCancel = { dragAcc = 0f },
                        onHorizontalDrag = { change, amount ->
                            change.consume()
                            dragAcc += amount
                        },
                    )
                },
        )
        LazyColumn(contentPadding = PaddingValues(bottom = 130.dp)) {
            when (key) {
                "外观" -> {
                    item {
                        Column(Modifier.padding(bottom = 10.dp)) {
                            Text("深浅色", color = p.text2, fontSize = 12.sp, modifier = Modifier.padding(start = 16.dp, top = 8.dp))
                            ChipRow(listOf("跟随系统", "浅色", "深色"), darkMode) { darkMode = it }
                            Text("毛玻璃", color = p.text2, fontSize = 12.sp, modifier = Modifier.padding(start = 16.dp, top = 12.dp))
                            SliderRow("模糊度", blur) { blur = it }
                            Text("主题色", color = p.text2, fontSize = 12.sp, modifier = Modifier.padding(start = 16.dp, top = 8.dp))
                            Row(Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
                                listOf(
                                    Color(0xFF4DBDF5), Color(0xFF16161A), Color(0xFF2FB37A),
                                    Color(0xFF8A5CFF), Color(0xFFD9A441), Color(0xFFE8577B),
                                ).forEach { c ->
                                    Box(
                                        Modifier
                                            .padding(end = 10.dp)
                                            .size(34.dp)
                                            .clip(CircleShape)
                                            .background(c),
                                    )
                                }
                            }
                        }
                    }
                }
                "隐私设置" -> {
                    item {
                        Column(
                            Modifier.padding(horizontal = 16.dp).clip(RoundedCornerShape(18.dp)).background(p.surface),
                        ) {
                            SwitchRow("展示我的访客记录", v1) { v1 = it }
                            SwitchRow("允许别人关注我", v2) { v2 = it }
                            SwitchRow("公开我的收藏", v3) { v3 = it }
                        }
                    }
                }
                else -> {
                    items(listOf("个人资料", "编辑资料", "修改密码", "设备管理")) { row ->
                        Column(
                            Modifier
                                .padding(horizontal = 16.dp)
                                .padding(bottom = 10.dp)
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(16.dp))
                                .background(p.surface)
                                .padding(16.dp),
                        ) {
                            Text(row, color = p.text, fontSize = 15.sp)
                        }
                    }
                }
            }
        }

        // 左侧边缘：右滑返回（浮层，不影响列表滚动）
        Box(
            Modifier
                .align(Alignment.CenterStart)
                .fillMaxHeight()
                .width(24.dp)
                .pointerInput(key) {
                    detectHorizontalDragGestures(
                        onDragEnd = {
                            if (dragAcc > 50f) onBack()
                            dragAcc = 0f
                        },
                        onDragCancel = { dragAcc = 0f },
                        onHorizontalDrag = { change, amount ->
                            change.consume()
                            dragAcc += amount
                        },
                    )
                },
        )
    }
}
