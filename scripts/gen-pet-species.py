#!/usr/bin/env python3
"""
生成灵宠「品种」种子数据 + 每个品种的卡通动物全身像（0 预算、纯代码画）。

输出：
  server/petSpeciesSeed.ts        400 个品种的种子（普通 200 / 稀有 100 / 史诗 60 / 传说 40）
  public/pet-art/<id>.svg         每个品种一张 200x200 的卡通动物形象

运行：python3 scripts/gen-pet-species.py
（结果确定：同一批 id 每次得到同样的名字和图片）

形象是「动物」而不是头像：走兽有身体/四肢/尾巴，鸟有喙翅，鱼有鳍尾，
蛙、龟、蟹、蝶、蜂各有各自的样子；传说带皇冠/光环/角等装饰。
"""
import os
import random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ART_DIR = os.path.join(ROOT, 'public', 'pet-art')
SEED_FILE = os.path.join(ROOT, 'server', 'petSpeciesSeed.ts')

# ---------------------------------------------------------------- 名字素材

PREFIXES = list(dict.fromkeys([
    '星', '月', '霜', '雪', '露', '雾', '霞', '岚', '风', '雷', '云', '雨', '烟',
    '焰', '冰', '寒', '晴', '夜', '晨', '暮', '晓', '光', '影', '梦', '幻', '灵',
    '玉', '珠', '晶', '金', '银', '铁', '青', '碧', '翠', '紫', '赤', '绯', '玄',
    '墨', '白', '素', '苍', '莹', '璃', '琥', '珀', '珊', '瑚', '琉', '陶', '瓷',
    '虹', '霓', '晖', '汐', '浪', '潮', '泉', '溪', '河', '湖', '海', '岩', '崖',
    '石', '沙', '漠', '林', '森', '竹', '花', '叶', '藤', '莲', '兰', '梅', '桃',
    '杏', '樱', '桂', '荷', '薇', '蓉', '葵', '草', '苔', '松', '柏', '枫', '柳',
    '桐', '榕', '杉', '麦', '稻', '芳', '馨', '熹', '琉璃', '琥珀', '珊瑚', '翡翠',
    '云母', '水晶',
]))

MAMMALS = ['狐', '兔', '猫', '狸', '鹿', '狼', '熊', '猴', '貂', '獾', '鼬', '猬',
           '鼠', '羊', '羚', '驼', '马', '狮', '虎', '豹', '象', '犀', '海豹', '海獭']
BIRDS = ['雀', '鹤', '鹰', '雕', '鸢', '鸮', '燕', '莺', '鹅', '鸭', '鹭', '鸥']
FISH = ['鱼', '鲸', '鲨']
TURTLES = ['龟', '玄武']
CRABS = ['蟹']
BUGS = ['蝶', '蜂', '萤']
FROGS = ['蛙', '蟾']
MYTH_BIRD = ['凤', '青鸟', '朱雀', '鲲', '鹏', '鸾']
MYTH_QUAD = ['龙', '麒麟', '貔貅', '白泽', '螭', '蛟', '应龙', '貘', '獬豸']

ANIMALS = list(dict.fromkeys(
    MAMMALS + BIRDS + FISH + TURTLES + CRABS + BUGS + FROGS + MYTH_BIRD + MYTH_QUAD
))

HABITS = [
    '喜欢在月光下打盹',
    '爱追着萤火虫跑',
    '总把露水当作小镜子',
    '一见到熟人就摇尾巴',
    '喜欢蹲在屋顶上看云',
    '最爱钻进花丛里捉迷藏',
    '生气时会鼓起脸颊',
    '会把捡到的小石头当宝贝',
    '经常偷偷数星星',
    '喜欢趴在书页上睡觉',
    '下雨天格外精神',
    '总想尝一口云朵的味道',
    '喜欢收集亮晶晶的东西',
    '会对着湖面练习吼声',
    '走路时尾巴一摇一摇',
    '喜欢跟着风跑',
    '天冷了会缩成一团',
    '偶尔会打个小喷嚏',
    '喜欢用爪子捧水喝',
    '认路的本事特别好',
    '被人夸奖会害羞',
    '喜欢在树下听叶子沙沙响',
    '睡着时会轻轻打呼噜',
    '看见蝴蝶就挪不动脚',
    '最喜欢清晨的第一缕光',
]

COUNTS = [('common', 200, 'c'), ('rare', 100, 'r'), ('epic', 60, 'e'), ('legend', 40, 'l')]

RARITY_LABEL = {'common': '普通', 'rare': '稀有', 'epic': '史诗', 'legend': '传说'}


# ---------------------------------------------------------------- 通用小形状

def star_path(x, y, r, fill, opacity=0.85):
    return (
        f'<path d="M {x} {y - r} L {x + r * 0.28} {y - r * 0.28} L {x + r} {y} '
        f'L {x + r * 0.28} {y + r * 0.28} L {x} {y + r} L {x - r * 0.28} {y + r * 0.28} '
        f'L {x - r} {y} L {x - r * 0.28} {y - r * 0.28} Z" fill="{fill}" opacity="{opacity}"/>'
    )


def shadow():
    return '<ellipse cx="100" cy="184" rx="42" ry="6" fill="#1a1a22" opacity="0.08"/>'


def make_palette(h, rarity):
    sat = {'common': 48, 'rare': 58, 'epic': 64, 'legend': 70}[rarity]
    return {
        'body': f'hsl({h}, {sat}%, 68%)',
        'dark': f'hsl({h}, {sat}%, 54%)',
        'light': f'hsl({h}, {sat}%, 80%)',
        'belly': f'hsl({h}, 48%, 93%)',
        'accent': f'hsl({(h + 42) % 360}, 72%, 54%)',
        'accent2': f'hsl({(h + 190) % 360}, 62%, 62%)',
        'ink': '#2d2a36',
        'pink': '#f3a7b6',
        'gold': '#f5c542',
    }


def sparkles(rng, n, c):
    out = []
    for _ in range(n):
        sx = rng.choice([26, 38, 163, 176, 30, 170])
        sy = rng.choice([24, 42, 48, 152, 138, 118])
        out.append(star_path(sx, sy, rng.randint(4, 8), '#ffffff', 0.9))
        out.append(star_path(sx, sy, rng.randint(2, 4), c['accent'], 0.9))
    return ''.join(out)


def rarity_decor(rng, c, rarity, crown_y=12):
    out = []
    if rarity == 'rare':
        out.append(sparkles(rng, 2, c))
    elif rarity == 'epic':
        out.append(sparkles(rng, 4, c))
    elif rarity == 'legend':
        out.append(sparkles(rng, 5, c))
        out.append(
            f'<circle cx="100" cy="106" r="80" fill="none" stroke="{c["gold"]}" '
            'stroke-width="2" stroke-dasharray="3 8" opacity="0.65"/>'
        )
        out.append(
            f'<path d="M74 {crown_y + 26} L86 {crown_y + 38} L100 {crown_y + 12} '
            f'L114 {crown_y + 38} L126 {crown_y + 26} L120 {crown_y + 48} L80 {crown_y + 48} Z" '
            f'fill="{c["gold"]}" stroke="#b8860b" stroke-width="2" stroke-linejoin="round"/>'
        )
    return ''.join(out)


# ---------------------------------------------------------------- 走兽（坐姿）

def mammal_svg(rng, c, rarity, animal):
    out = [shadow()]

    # 翅膀（神话走兽）
    myth = animal in MYTH_QUAD
    if myth:
        out.append(
            f'<path d="M64 116 C46 104 34 86 28 64 C48 76 64 88 78 102 Z" fill="{c["accent"]}" opacity="0.8"/>'
        )
        out.append(
            f'<path d="M136 116 C154 104 166 86 172 64 C152 76 136 88 122 102 Z" fill="{c["accent"]}" opacity="0.8"/>'
        )

    # 尾巴
    if animal == '兔':
        out.append(f'<circle cx="150" cy="146" r="14" fill="{c["light"]}"/>')
    elif animal in ('熊', '象', '犀', '海豹', '海獭', '羊', '羚', '驼', '马'):
        out.append(f'<circle cx="146" cy="150" r="8" fill="{c["dark"]}" opacity="0.6"/>')
    elif animal in ('狐', '狼', '貂', '獾', '鼬', '猬', '鹿', '麒麟', '貔貅', '白泽', '獬豸', '貘', '螭'):
        out.append(
            f'<path d="M130 148 C170 166 190 132 178 92 C172 116 158 122 144 124 Z" fill="{c["dark"]}"/>'
        )
        out.append(
            f'<path d="M168 102 C172 118 170 134 162 146" fill="none" stroke="{c["light"]}" '
            'stroke-width="4" stroke-linecap="round" opacity="0.7"/>'
        )
    else:  # 猫、虎、豹、狮、猴、鼠、龙……
        out.append(
            f'<path d="M134 150 C170 150 182 124 172 96" fill="none" stroke="{c["dark"]}" '
            'stroke-width="11" stroke-linecap="round"/>'
        )

    # 后腿
    out.append(f'<ellipse cx="80" cy="168" rx="15" ry="17" fill="{c["dark"]}"/>')
    out.append(f'<ellipse cx="120" cy="168" rx="15" ry="17" fill="{c["dark"]}"/>')

    # 身体
    out.append(f'<ellipse cx="100" cy="136" rx="43" ry="40" fill="{c["body"]}"/>')
    out.append(f'<ellipse cx="100" cy="147" rx="28" ry="27" fill="{c["belly"]}" opacity="0.92"/>')

    # 前爪
    out.append(f'<ellipse cx="64" cy="140" rx="11" ry="15" fill="{c["dark"]}"/>')
    out.append(f'<ellipse cx="136" cy="140" rx="11" ry="15" fill="{c["dark"]}"/>')

    # 狮子的鬃毛（在头后面）
    if animal == '狮':
        for i in range(0, 360, 30):
            import math

            rx = 100 + 47 * math.cos(math.radians(i))
            ry = 86 + 47 * math.sin(math.radians(i))
            out.append(f'<circle cx="{rx:.1f}" cy="{ry:.1f}" r="16" fill="{c["accent"]}"/>')

    # 耳朵
    if animal == '兔':
        out.append(f'<ellipse cx="76" cy="34" rx="12" ry="30" fill="{c["dark"]}" transform="rotate(-12 76 34)"/>')
        out.append(f'<ellipse cx="124" cy="34" rx="12" ry="30" fill="{c["dark"]}" transform="rotate(12 124 34)"/>')
        out.append(f'<ellipse cx="76" cy="36" rx="6" ry="20" fill="{c["pink"]}" transform="rotate(-12 76 36)"/>')
        out.append(f'<ellipse cx="124" cy="36" rx="6" ry="20" fill="{c["pink"]}" transform="rotate(12 124 36)"/>')
    elif animal == '鹿':
        for sx in (-1, 1):
            bx = 100 + sx * 24
            out.append(
                f'<path d="M{bx} 52 C{bx - sx * 6} 38 {bx - sx * 8} 24 {bx - sx * 10} 12 '
                f'M{bx - sx * 6} 32 L{bx - sx * 20} 24 M{bx - sx * 4} 24 L{bx + sx * 4} 14" '
                f'fill="none" stroke="#b98b5a" stroke-width="5" stroke-linecap="round"/>'
            )
    elif animal in ('羊', '羚'):
        for sx in (-1, 1):
            bx = 100 + sx * 24
            out.append(
                f'<path d="M{bx} 56 C{bx + sx * 20} 44 {bx + sx * 22} 24 {bx + sx * 10} 16 '
                f'C{bx + sx * 14} 34 {bx + sx * 8} 46 {bx} 48 Z" fill="{c["accent"]}"/>'
            )
    elif animal in ('熊', '猴', '鼠', '象', '海豹', '海獭'):
        out.append(f'<circle cx="66" cy="56" r="19" fill="{c["dark"]}"/>')
        out.append(f'<circle cx="134" cy="56" r="19" fill="{c["dark"]}"/>')
        out.append(f'<circle cx="66" cy="56" r="9" fill="{c["pink"]}" opacity="0.7"/>')
        out.append(f'<circle cx="134" cy="56" r="9" fill="{c["pink"]}" opacity="0.7"/>')
    elif myth:
        for sx in (-1, 1):
            bx = 100 + sx * 26
            out.append(
                f'<path d="M{bx} 54 C{bx + sx * 14} 40 {bx + sx * 12} 24 {bx + sx * 4} 12 '
                f'C{bx + sx * 4} 28 {bx + sx * 6} 40 {bx} 48 Z" fill="{c["accent"]}"/>'
            )
    else:  # 尖耳：狐狼猫狸虎豹貂獾鼬猬犀驼马
        out.append(f'<path d="M72 58 L52 16 L95 45 Z" fill="{c["dark"]}"/>')
        out.append(f'<path d="M128 58 L148 16 L105 45 Z" fill="{c["dark"]}"/>')
        out.append(f'<path d="M74 52 L61 27 L84 44 Z" fill="{c["pink"]}" opacity="0.8"/>')
        out.append(f'<path d="M126 52 L139 27 L116 44 Z" fill="{c["pink"]}" opacity="0.8"/>')

    # 头
    out.append(f'<circle cx="100" cy="86" r="41" fill="{c["body"]}"/>')

    # 花纹
    if animal == '虎':
        for i in range(3):
            out.append(
                f'<path d="M{86 + i * 14} 50 l0 12" stroke="{c["ink"]}" stroke-width="5" '
                'stroke-linecap="round" opacity="0.55"/>'
            )
        out.append(f'<path d="M46 132 l16 -6 M44 142 l16 0 M150 132 l-16 -6" stroke="{c["ink"]}" stroke-width="5" stroke-linecap="round" opacity="0.5"/>')
    elif animal == '豹':
        for px, py in ((78, 126), (96, 144), (116, 122), (122, 148), (64, 150)):
            out.append(f'<circle cx="{px}" cy="{py}" r="5" fill="{c["ink"]}" opacity="0.35"/>')
    elif animal == '鹿':
        for px, py in ((78, 128), (100, 118), (120, 134), (92, 148), (62, 146)):
            out.append(f'<circle cx="{px}" cy="{py}" r="4.5" fill="{c["light"]}" opacity="0.9"/>')

    # 脸
    out.append(f'<ellipse cx="100" cy="106" rx="21" ry="14" fill="{c["belly"]}"/>')
    out.append(f'<path d="M95 99 h10 l-5 6 z" fill="{c["ink"]}"/>')
    out.append(
        f'<path d="M100 105 q0 6 -7 6 M100 105 q0 6 7 6" fill="none" stroke="{c["ink"]}" '
        'stroke-width="2.2" stroke-linecap="round"/>'
    )
    out.append(f'<circle cx="82" cy="86" r="6" fill="{c["ink"]}"/>')
    out.append(f'<circle cx="118" cy="86" r="6" fill="{c["ink"]}"/>')
    out.append(f'<circle cx="84" cy="84" r="1.8" fill="#ffffff"/>')
    out.append(f'<circle cx="120" cy="84" r="1.8" fill="#ffffff"/>')
    out.append(f'<ellipse cx="65" cy="102" rx="8" ry="5" fill="{c["pink"]}" opacity="0.5"/>')
    out.append(f'<ellipse cx="135" cy="102" rx="8" ry="5" fill="{c["pink"]}" opacity="0.5"/>')

    # 胡须（猫/狐）
    if animal in ('猫', '狐', '狼', '虎', '豹', '鼠'):
        out.append(
            f'<path d="M70 108 L50 102 M70 112 L50 114 M130 108 L150 102 M130 112 L150 114" '
            f'stroke="{c["ink"]}" stroke-width="1.6" opacity="0.45" stroke-linecap="round"/>'
        )

    out.append(rarity_decor(rng, c, rarity, crown_y=6))
    return ''.join(out)


# ---------------------------------------------------------------- 鸟

def bird_svg(rng, c, rarity, animal):
    out = [shadow()]
    # 尾羽
    out.append(f'<path d="M124 130 L166 118 L158 148 L146 156 Z" fill="{c["accent"]}"/>')
    out.append(f'<path d="M120 140 L162 144 L148 164 Z" fill="{c["dark"]}"/>')
    # 身体
    out.append(f'<ellipse cx="100" cy="120" rx="38" ry="44" fill="{c["body"]}"/>')
    out.append(f'<ellipse cx="100" cy="130" rx="23" ry="30" fill="{c["belly"]}" opacity="0.92"/>')
    # 翅膀
    out.append(f'<ellipse cx="66" cy="116" rx="15" ry="28" fill="{c["dark"]}" transform="rotate(22 66 116)"/>')
    out.append(f'<ellipse cx="134" cy="116" rx="15" ry="28" fill="{c["dark"]}" transform="rotate(-22 134 116)"/>')
    # 腿
    out.append(f'<path d="M90 158 L90 174 M110 158 L110 174" stroke="#c98a3a" stroke-width="4" stroke-linecap="round"/>')
    out.append(f'<path d="M84 176 L90 174 L96 176 M104 176 L110 174 L116 176" stroke="#c98a3a" stroke-width="3" fill="none" stroke-linecap="round"/>')
    # 头
    out.append(f'<circle cx="100" cy="72" r="30" fill="{c["body"]}"/>')
    # 嘴
    out.append(f'<path d="M100 70 L128 78 L100 88 Z" fill="#f2a63a"/>')
    # 眼睛
    out.append(f'<circle cx="88" cy="68" r="5" fill="{c["ink"]}"/>')
    out.append(f'<circle cx="89.5" cy="66.5" r="1.6" fill="#ffffff"/>')
    out.append(f'<ellipse cx="81" cy="82" rx="6" ry="3.5" fill="{c["pink"]}" opacity="0.45"/>')
    # 鹤/凤 的冠羽
    if animal in ('鹤', '凤', '青鸟', '朱雀', '鸾'):
        out.append(f'<path d="M100 42 C94 28 96 18 100 10 C102 22 106 30 104 42 Z" fill="{c["accent"]}"/>')
        out.append(f'<path d="M90 44 C82 30 82 20 84 14 C88 24 94 32 96 44 Z" fill="{c["accent"]}" opacity="0.8"/>')
        out.append(f'<path d="M110 44 C118 30 118 20 116 14 C112 24 106 32 104 44 Z" fill="{c["accent"]}" opacity="0.8"/>')
    if animal == '鹤':
        out.append(f'<circle cx="100" cy="42" r="5" fill="#e34b4b"/>')

    out.append(rarity_decor(rng, c, rarity, crown_y=0))
    return ''.join(out)


# ---------------------------------------------------------------- 鱼

def fish_svg(rng, c, rarity):
    out = []
    out.append('<circle cx="164" cy="42" r="6" fill="#ffffff" opacity="0.7"/>')
    out.append('<circle cx="176" cy="28" r="4" fill="#ffffff" opacity="0.6"/>')
    # 尾
    out.append(f'<path d="M130 112 L176 84 L164 112 L176 140 Z" fill="{c["dark"]}"/>')
    # 背鳍
    out.append(f'<path d="M74 82 L96 50 L116 82 Z" fill="{c["dark"]}"/>')
    # 身体
    out.append(f'<ellipse cx="88" cy="112" rx="50" ry="34" fill="{c["body"]}"/>')
    out.append(f'<ellipse cx="86" cy="122" rx="32" ry="20" fill="{c["belly"]}" opacity="0.85"/>')
    # 侧鳍
    out.append(f'<ellipse cx="98" cy="118" rx="14" ry="7" fill="{c["dark"]}" transform="rotate(28 98 118)"/>')
    # 眼
    out.append(f'<circle cx="62" cy="102" r="7" fill="#ffffff"/>')
    out.append(f'<circle cx="61" cy="103" r="4" fill="{c["ink"]}"/>')
    out.append(f'<circle cx="63" cy="101" r="1.4" fill="#ffffff"/>')
    # 嘴
    out.append(f'<path d="M40 116 Q46 122 40 128" fill="none" stroke="{c["ink"]}" stroke-width="3" stroke-linecap="round"/>')
    # 鳞
    out.append(f'<path d="M90 96 q6 6 0 12 M104 92 q6 6 0 12 M118 98 q6 6 0 12" fill="none" stroke="{c["light"]}" stroke-width="2.5" opacity="0.8"/>')

    out.append(rarity_decor(rng, c, rarity, crown_y=4))
    return ''.join(out)


# ---------------------------------------------------------------- 龟

def turtle_svg(rng, c, rarity):
    out = [shadow()]
    # 腿
    for x in (58, 78, 120, 142):
        out.append(f'<ellipse cx="{x}" cy="164" rx="12" ry="14" fill="{c["dark"]}"/>')
    # 头
    out.append(f'<circle cx="150" cy="94" r="19" fill="{c["body"]}"/>')
    out.append(f'<circle cx="156" cy="90" r="4" fill="{c["ink"]}"/>')
    out.append(f'<path d="M150 100 Q157 103 158 98" fill="none" stroke="{c["ink"]}" stroke-width="2" stroke-linecap="round"/>')
    # 尾巴
    out.append(f'<path d="M40 128 L20 140 L44 146 Z" fill="{c["dark"]}"/>')
    # 壳
    out.append(f'<ellipse cx="98" cy="118" rx="52" ry="36" fill="{c["accent"]}"/>')
    out.append(f'<ellipse cx="98" cy="118" rx="52" ry="36" fill="none" stroke="{c["dark"]}" stroke-width="3"/>')
    # 壳纹
    out.append(f'<ellipse cx="98" cy="118" rx="26" ry="18" fill="none" stroke="{c["dark"]}" stroke-width="3" opacity="0.8"/>')
    for px, py in ((58, 118), (138, 118), (98, 94), (98, 142)):
        out.append(f'<circle cx="{px}" cy="{py}" r="6" fill="{c["dark"]}" opacity="0.5"/>')
    out.append(rarity_decor(rng, c, rarity, crown_y=8))
    return ''.join(out)


# ---------------------------------------------------------------- 蟹

def crab_svg(rng, c, rarity):
    out = [shadow()]
    # 腿
    for sx in (-1, 1):
        for i in range(3):
            y = 118 + i * 18
            out.append(
                f'<path d="M{100 + sx * 38} {y} L{100 + sx * (60 + i * 6)} {y + 6}" '
                f'stroke="{c["dark"]}" stroke-width="6" stroke-linecap="round"/>'
            )
    # 钳子（两只大钳）
    for sx in (-1, 1):
        cx = 100 + sx * 62
        cy = 80
        out.append(f'<circle cx="{cx}" cy="{cy}" r="20" fill="{c["dark"]}"/>')
        out.append(f'<path d="M{cx + sx * 18} {cy - 4} L{cx + sx * 36} {cy - 16} L{cx + sx * 22} {cy + 4} Z" fill="{c["dark"]}"/>')
        out.append(f'<path d="M{cx - sx * 6} {cy - 2} l{sx * 24} -4" stroke="{c["belly"]}" stroke-width="3"/>')
    # 眼睛
    for sx in (-1, 1):
        ex = 100 + sx * 16
        out.append(f'<path d="M{ex} 96 L{ex} 74" stroke="{c["dark"]}" stroke-width="4"/>')
        out.append(f'<circle cx="{ex}" cy="68" r="7" fill="#ffffff"/>')
        out.append(f'<circle cx="{ex}" cy="69" r="3.5" fill="{c["ink"]}"/>')
    # 壳
    out.append(f'<ellipse cx="100" cy="120" rx="46" ry="30" fill="{c["body"]}"/>')
    out.append(f'<ellipse cx="100" cy="128" rx="28" ry="14" fill="{c["belly"]}" opacity="0.6"/>')
    out.append(f'<path d="M92 128 Q100 136 108 128" fill="none" stroke="{c["ink"]}" stroke-width="3" stroke-linecap="round"/>')
    out.append(rarity_decor(rng, c, rarity, crown_y=10))
    return ''.join(out)


# ---------------------------------------------------------------- 蝶 / 蜂 / 萤

def butterfly_svg(rng, c, rarity, animal):
    out = []
    wing = c['body'] if animal != '蝶' else c['accent']
    # 翅膀
    for sx in (-1, 1):
        out.append(
            f'<ellipse cx="{100 + sx * 30}" cy="88" rx="26" ry="32" fill="{wing}" '
            f'transform="rotate({sx * -22} {100 + sx * 30} 88)"/>'
        )
        out.append(
            f'<ellipse cx="{100 + sx * 22}" cy="136" rx="18" ry="22" fill="{c["dark"]}" '
            f'transform="rotate({sx * 18} {100 + sx * 22} 136)"/>'
        )
        out.append(f'<circle cx="{100 + sx * 30}" cy="86" r="7" fill="{c["belly"]}" opacity="0.9"/>')
        out.append(f'<circle cx="{100 + sx * 22}" cy="136" r="5" fill="{c["belly"]}" opacity="0.8"/>')
    # 身体
    out.append(f'<ellipse cx="100" cy="112" rx="7" ry="32" fill="{c["ink"]}"/>')
    out.append(f'<circle cx="100" cy="82" r="12" fill="{c["dark"]}"/>')
    # 触角
    out.append(f'<path d="M96 76 C86 62 78 58 70 52 M104 76 C114 62 122 58 130 52" fill="none" stroke="{c["ink"]}" stroke-width="2.5" stroke-linecap="round"/>')
    out.append(f'<circle cx="70" cy="52" r="4" fill="{c["accent"]}"/>')
    out.append(f'<circle cx="130" cy="52" r="4" fill="{c["accent"]}"/>')
    out.append(f'<circle cx="96" cy="82" r="2.5" fill="#ffffff"/>')
    out.append(f'<circle cx="104" cy="82" r="2.5" fill="#ffffff"/>')
    out.append(rarity_decor(rng, c, rarity, crown_y=4))
    return ''.join(out)


def bee_svg(rng, c, rarity):
    out = []
    # 翅膀
    out.append(f'<ellipse cx="76" cy="64" rx="22" ry="13" fill="#ffffff" opacity="0.85" transform="rotate(-30 76 64)"/>')
    out.append(f'<ellipse cx="124" cy="64" rx="22" ry="13" fill="#ffffff" opacity="0.85" transform="rotate(30 124 64)"/>')
    # 身体
    out.append(f'<ellipse cx="100" cy="122" rx="30" ry="36" fill="#f2c14e"/>')
    for yy in (104, 122, 140):
        out.append(f'<path d="M72 {yy} Q100 {yy + 8} 128 {yy}" fill="none" stroke="{c["ink"]}" stroke-width="7" opacity="0.75"/>')
    # 尾刺
    out.append(f'<path d="M92 156 L100 178 L108 156 Z" fill="{c["ink"]}"/>')
    # 头
    out.append(f'<circle cx="100" cy="80" r="22" fill="{c["dark"]}"/>')
    # 触角
    out.append(f'<path d="M92 60 C86 46 80 42 74 38 M108 60 C114 46 120 42 126 38" fill="none" stroke="{c["ink"]}" stroke-width="2.5" stroke-linecap="round"/>')
    out.append(f'<circle cx="74" cy="38" r="4" fill="{c["accent"]}"/>')
    out.append(f'<circle cx="126" cy="38" r="4" fill="{c["accent"]}"/>')
    # 眼
    out.append(f'<circle cx="90" cy="78" r="5.5" fill="#ffffff"/>')
    out.append(f'<circle cx="110" cy="78" r="5.5" fill="#ffffff"/>')
    out.append(f'<circle cx="91" cy="79" r="3" fill="{c["ink"]}"/>')
    out.append(f'<circle cx="109" cy="79" r="3" fill="{c["ink"]}"/>')
    out.append(f'<path d="M93 90 Q100 96 107 90" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round"/>')
    out.append(rarity_decor(rng, c, rarity, crown_y=0))
    return ''.join(out)


# ---------------------------------------------------------------- 蛙

def frog_svg(rng, c, rarity):
    out = [shadow()]
    # 后腿
    out.append(f'<ellipse cx="64" cy="156" rx="22" ry="14" fill="{c["dark"]}"/>')
    out.append(f'<ellipse cx="136" cy="156" rx="22" ry="14" fill="{c["dark"]}"/>')
    # 身体
    out.append(f'<ellipse cx="100" cy="124" rx="46" ry="40" fill="{c["body"]}"/>')
    out.append(f'<ellipse cx="100" cy="134" rx="30" ry="26" fill="{c["belly"]}" opacity="0.9"/>')
    # 眼睛鼓包
    out.append(f'<circle cx="78" cy="74" r="19" fill="{c["body"]}"/>')
    out.append(f'<circle cx="122" cy="74" r="19" fill="{c["body"]}"/>')
    out.append(f'<circle cx="78" cy="74" r="13" fill="#ffffff"/>')
    out.append(f'<circle cx="122" cy="74" r="13" fill="#ffffff"/>')
    out.append(f'<circle cx="80" cy="76" r="6" fill="{c["ink"]}"/>')
    out.append(f'<circle cx="120" cy="76" r="6" fill="{c["ink"]}"/>')
    out.append(f'<circle cx="82" cy="73" r="1.8" fill="#ffffff"/>')
    out.append(f'<circle cx="122" cy="73" r="1.8" fill="#ffffff"/>')
    # 嘴
    out.append(f'<path d="M70 112 Q100 134 130 112" fill="none" stroke="{c["ink"]}" stroke-width="3.5" stroke-linecap="round"/>')
    # 腮红
    out.append(f'<ellipse cx="58" cy="120" rx="8" ry="5" fill="{c["pink"]}" opacity="0.5"/>')
    out.append(f'<ellipse cx="142" cy="120" rx="8" ry="5" fill="{c["pink"]}" opacity="0.5"/>')
    out.append(rarity_decor(rng, c, rarity, crown_y=6))
    return ''.join(out)


# ---------------------------------------------------------------- 主流程

def animal_of(name: str) -> str:
    base = name[:-1] if name and name[-1] in '王皇神圣尊' else name
    candidates = [a for a in ANIMALS if base.endswith(a)]
    return max(candidates, key=len) if candidates else '狐'


def kind_of(animal: str) -> str:
    if animal in MYTH_BIRD or animal in BIRDS:
        return 'bird'
    if animal in FISH:
        return 'fish'
    if animal in TURTLES:
        return 'turtle'
    if animal in CRABS:
        return 'crab'
    if animal in BUGS:
        return 'bug'
    if animal in FROGS:
        return 'frog'
    return 'mammal'


def draw_creature(seed: str, rarity: str, animal: str) -> str:
    rng = random.Random(seed + ':' + animal)
    h = rng.randrange(0, 360)
    c = make_palette(h, rarity)
    kind = kind_of(animal)

    if kind == 'bird':
        inner = bird_svg(rng, c, rarity, animal)
    elif kind == 'fish':
        inner = fish_svg(rng, c, rarity)
    elif kind == 'turtle':
        inner = turtle_svg(rng, c, rarity)
    elif kind == 'crab':
        inner = crab_svg(rng, c, rarity)
    elif kind == 'bug':
        inner = butterfly_svg(rng, c, rarity, animal) if animal == '蝶' else bee_svg(rng, c, rarity)
    elif kind == 'frog':
        inner = frog_svg(rng, c, rarity)
    else:
        inner = mammal_svg(rng, c, rarity, animal)

    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" '
        'width="256" height="256">'
        '<rect width="200" height="200" fill="none"/>'
        + inner
        + '</svg>'
    )


def main():
    os.makedirs(ART_DIR, exist_ok=True)
    rng = random.Random(20251225)

    used = set()
    names_by_rarity = {}
    for rarity, count, _prefix in COUNTS:
        names = []
        suffix = '王' if rarity == 'legend' else ''
        guard = 0
        while len(names) < count and guard < 500000:
            guard += 1
            n = rng.choice(PREFIXES) + rng.choice(ANIMALS) + suffix
            if n in used:
                continue
            used.add(n)
            names.append(n)
        names_by_rarity[rarity] = names

    items = []
    for rarity, count, prefix in COUNTS:
        for i, name in enumerate(names_by_rarity[rarity], start=1):
            sid = f'{prefix}{i:03d}'
            animal = animal_of(name)
            habit = HABITS[(i * 7 + len(name) * 3 + count) % len(HABITS)]
            desc = f'{RARITY_LABEL[rarity]}品种。{habit}。'
            items.append({
                'id': sid,
                'name': name,
                'rarity': rarity,
                'description': desc,
                'imageUrl': f'/pet-art/{sid}.svg',
                'animal': animal,
            })

    for it in items:
        svg = draw_creature(it['id'], it['rarity'], it['animal'])
        with open(os.path.join(ART_DIR, it['id'] + '.svg'), 'w', encoding='utf-8') as f:
            f.write(svg)

    lines = []
    lines.append('// 由 scripts/gen-pet-species.py 生成，请勿手改。')
    lines.append('// 400 个灵宠品种：普通 200 / 稀有 100 / 史诗 60 / 传说 40（典藏留空，由管理员自制）。')
    lines.append('export interface PetSpeciesSeed {')
    lines.append('  id: string')
    lines.append('  name: string')
    lines.append('  rarity: "common" | "rare" | "epic" | "legend"')
    lines.append('  description: string')
    lines.append('  imageUrl: string')
    lines.append('}')
    lines.append('')
    lines.append('export const PET_SPECIES_SEED: PetSpeciesSeed[] = [')
    for it in items:
        lines.append(
            '  { id: %s, name: %s, rarity: %s, description: %s, imageUrl: %s },'
            % (
                repr(it['id']).replace('"', "'"),
                repr(it['name']).replace('"', "'"),
                repr(it['rarity']).replace('"', "'"),
                repr(it['description']).replace('"', "'"),
                repr(it['imageUrl']).replace('"', "'"),
            )
        )
    lines.append(']')
    lines.append('')
    lines.append("export const PET_SPECIES_SEED_VERSION = '2'")
    lines.append('')
    with open(SEED_FILE, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines))

    print('species:', len(items))
    print('svg files:', len([x for x in os.listdir(ART_DIR) if x.endswith('.svg')]))
    from collections import Counter
    print('kinds:', Counter(kind_of(it['animal']) for it in items))


if __name__ == '__main__':
    main()
