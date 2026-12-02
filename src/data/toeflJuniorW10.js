/**
 * 小托福加油站 · Week 10（阅读词义理解 + 语用时间状语从句）
 *
 * 数据来源：Week 10 讲义 PDF（12 页：专项练习、阅读实战、语用专项与实战）
 *          + 答案解析 PDF（5 页：答案、正确选项、解析依据）。
 * 静态数据，零网络请求。阅读文章正文不入库，面板保留题干、选项与解题逻辑；
 * 语用专项练习按 A–E 五节折叠展示，答案键先按解析 PDF 逐题核对后录入。
 */

export const WEEK = {
  "key": "w10",
  "label": "Week 10",
  "subject": "阅读 + 语用（时间状语从句）",
  "parts": [
    {
      "key": "a",
      "title": "PART A · 阅读",
      "subtitle": "词义理解题（Vocabulary）",
      "drills": [
        {
          "title": "专项练习 · Passage 1",
          "prompt": "The school garden committee put a low fence around the new seedlings. The fence did not keep people out of the garden; it simply marked the area where the young plants were growing. Students were asked to walk around it so the seedlings would not be stepped on.\n\nAs used in the passage, “marked” is closest in meaning to\nA. made a note about    B. showed the limits of    C. colored brightly    D. celebrated",
          "answer": "B · showed the limits of",
          "note": "围栏标出幼苗区域的边界，学生绕开它避免踩到幼苗。marked 指“标出、划定”。"
        },
        {
          "title": "专项练习 · Passage 2",
          "prompt": "Some desert plants can withstand long periods without rain. Their roots may spread widely, and their small leaves lose less water in the hot sun. These features help them remain alive until rain returns.\n\nAs used in the passage, “withstand” is closest in meaning to\nA. be harmed by    B. search for    C. survive    D. prepare for",
          "answer": "C · survive",
          "note": "末句 remain alive 提示，根和叶帮助这些植物在干旱中活下来。withstand 指“经受住、存活”。"
        },
        {
          "title": "专项练习 · Passage 3",
          "prompt": "When bees visit flowers, pollen sticks to their bodies. As they fly to other flowers, they carry this pollen with them. In this way, bees help spread pollen among plants, allowing many of them to produce seeds.\n\nAs used in the passage, “spread” is closest in meaning to\nA. protect from danger    B. make less important    C. change into a new form    D. move from one place to another",
          "answer": "D · move from one place to another",
          "note": "蜜蜂把花粉从一朵花带到另一朵花，spread 指“传播、散布”。"
        },
        {
          "title": "专项练习 · Passage 4",
          "prompt": "The brown owl rested on a branch near the tree trunk. Its feathers had nearly the same color as the bark, so hikers walking below did not notice it. The owl stayed still until the trail was quiet.\n\nAs used in the passage, “notice” is closest in meaning to\nA. become aware of    B. look after    C. hear clearly    D. be surprised by",
          "answer": "A · become aware of",
          "note": "猫头鹰羽毛颜色接近树皮，徒步者因此没有发现它。notice 指“注意到、察觉到”。"
        },
        {
          "title": "专项练习 · Passage 5",
          "prompt": "Each year, the city council sets aside money for parks, libraries, and road repairs. Before making a final plan, council members listen to residents and review the cost of each project. This helps them decide how to use the money. As used in the passage, “sets aside” is closest in meaning to\nA. spends immediately    B. saves for a particular purpose    C. removes from a list    D. borrows from someone",
          "answer": "B · saves for a particular purpose",
          "note": "市议会把一部分钱留给公园、图书馆和道路维修，sets aside 指“留出、预留”。"
        }
      ],
      "groups": [
        {
          "key": "a0",
          "label": "Exam practice · Basic · How Birds Stay Warm in Winter · Questions 1-5",
          "passageNote": "阅读文章正文见原讲义，面板保留题干与解题逻辑",
          "questions": [
            {
              "n": 1,
              "q": "In paragraph 1, the word “insulate” is closest in meaning to",
              "options": ["cover with water", "make heavier for flight", "allow heat to escape from", "keep from losing heat"],
              "answer": 3,
              "why": {
                "right": "第 1 段用 slowing the loss of heat 解释 insulate，羽毛减缓鸟身体热量散失，起到保温作用。",
                "wrong": ["A 用水覆盖：与 heat loss 无关。", "B 让飞行更重：原文未提。", "C 让热量逃逸：与 slowing the loss of heat 相反。"]
              }
            },
            {
              "n": 2,
              "q": "In paragraph 3, the word “fluff” is closest in meaning to",
              "options": ["raise and spread out", "make wet", "clean with the bill", "pull out completely"],
              "answer": 0,
              "why": {
                "right": "鸟把羽毛蓬松起来，lift them away from the body，增加空气层厚度。fluff 指“蓬松地竖起”。",
                "wrong": ["B 弄湿：未提及。", "C 用喙清理：那是 preening。", "D 完全拔掉：与增加空气层相反。"]
              }
            },
            {
              "n": 3,
              "q": "According to paragraph 2, what helps trap warm air near a bird’s body?",
              "options": ["The food stored in the bird’s nest", "The bird’s long outer feathers alone", "Small spaces between the feathers", "Oil from a gland near the tail"],
              "answer": 2,
              "why": {
                "right": "第 2 段说明，羽毛之间的小气穴（small pockets of air）能留住身体散发的热量。",
                "wrong": ["A 巢里的食物：未提及。", "B 仅靠长外层羽毛：原文强调的是羽毛之间的空气层。", "D 尾腺油脂：作用是防水，不是保暖空气层。"]
              }
            },
            {
              "n": 4,
              "q": "Why does the author mention preening in paragraph 4?",
              "options": ["To explain why birds cannot fly in winter", "To explain how birds keep their feathers arranged and clean", "To show that birds use their bills mainly to find food", "To compare birds that live in warm and cold places"],
              "answer": 1,
              "why": {
                "right": "文中说梳理羽毛能清洁、整理羽毛，并把松开的部分重新勾连起来。",
                "wrong": ["A 解释冬天不能飞：与原文相反。", "C 喙主要用来找食物：段落讲整理羽毛。", "D 比较冷暖地区鸟类：未提及。"]
              }
            },
            {
              "n": 5,
              "q": "What is the passage mainly about?",
              "options": ["Why all birds migrate to warmer places", "Why birds grow new feathers every winter", "How birds use and care for feathers to help stay warm", "How birds find food under snow"],
              "answer": 2,
              "why": {
                "right": "全文介绍羽毛的结构、调节和护理如何帮助鸟类保暖。",
                "wrong": ["A 所有鸟都迁徙：与文中 stay in cold places 矛盾。", "B 每年冬天长新羽毛：未提及。", "D 雪下找食物：未提及。"]
              }
            }
          ]
        },
        {
          "key": "a1",
          "label": "Exam practice · Advanced · Mary Anning · Questions 1-7",
          "passageNote": "人物传记正文见原讲义，面板保留题干与解题逻辑",
          "questions": [
            {
              "n": 1,
              "q": "What is the passage mainly about?",
              "options": [
                "How private collectors learned to identify living reptiles",
                "Why the cliffs near Lyme Regis stopped producing fossils",
                "How scientists built the first museum in Lyme Regis",
                "How Mary Anning’s fossil work and knowledge contributed to the study of ancient life"
              ],
              "answer": 3,
              "why": {
                "right": "文章介绍 Anning 的化石发现、研究工作、获得认可的困难，以及她留下的影响。",
                "wrong": ["A 收藏家识别活体爬行动物：偏离主题。", "B 悬崖停止产出化石：文中未说停止。", "C 建第一座博物馆：未提及。"]
              }
            },
            {
              "n": 2,
              "q": "In paragraph 1, the word “exposed” is closest in meaning to",
              "options": ["covered carefully", "made visible", "measured exactly", "carried away"],
              "answer": 1,
              "why": {
                "right": "风暴过后新露出的岩面让 Anning 能寻找标本，exposed 指“使显露”。",
                "wrong": ["A 仔细覆盖：与 revealed 相反。", "C 精确测量：未提及。", "D 带走：不符合 searched the cliffs 的语境。"]
              }
            },
            {
              "n": 3,
              "q": "In paragraph 2, the word “delicate” is closest in meaning to",
              "options": ["easily damaged", "very old", "difficult to find", "unusually large"],
              "answer": 0,
              "why": {
                "right": "化石的脆弱部分容易在采集时受损，delicate 指“易损的、脆弱的”。",
                "wrong": ["B 非常古老：古老不等于易损。", "C 难以发现：文中说她知道去哪里找。", "D 异常巨大：与语境相反。"]
              }
            },
            {
              "n": 4,
              "q": "In paragraph 4, the phrase “public credit” is closest in meaning to",
              "options": ["a written description of a fossil", "permission to join a local club", "recognition for someone’s contribution", "money paid by museum visitors"],
              "answer": 2,
              "why": {
                "right": "本段说她的专业能力受到重视，但她获得的认可有限。public credit 指“公开认可、荣誉”。",
                "wrong": ["A 化石的文字描述：未提及。", "B 加入俱乐部的许可：未提及。", "D 博物馆游客付的钱：credit 不是收入。"]
              }
            },
            {
              "n": 5,
              "q": "According to paragraph 3, what did Anning do besides finding fossils?",
              "options": ["She studied specimens and shared observations about them.", "She opened a scientific institution for women.", "She wrote a book about living sea animals.", "She taught collectors how to build museums."],
              "answer": 0,
              "why": {
                "right": "第 3 段提到，她会仔细研究标本，并把观察结果分享给研究者。",
                "wrong": ["B 为女性开科学机构：文中反说女性进入机构受限。", "C 写活体海洋动物书：未提及。", "D 教收藏家建博物馆：未提及。"]
              }
            },
            {
              "n": 6,
              "q": "Why did Anning sell fossils to museums and private collectors?",
              "options": ["Scientists refused to examine fossils they found themselves.", "The cliffs were about to be closed to visitors.", "The fossils could not be studied in Lyme Regis.", "The sales helped her earn a living."],
              "answer": 3,
              "why": {
                "right": "第 4 段直接说明，出售化石能帮助她维持生计。",
                "wrong": ["A 科学家拒绝研究：文中说研究者重视她的专业知识。", "B 悬崖将对游客关闭：未提及。", "C 化石无法在当地研究：未提及。"]
              }
            },
            {
              "n": 7,
              "q": "What can be inferred about the recognition Anning received during her lifetime?",
              "options": [
                "She became well known only after she stopped selling fossils.",
                "A scientist could rely on her knowledge without publicly naming her.",
                "Only museum visitors knew about her discoveries.",
                "Every collector received the same recognition as the scientists."
              ],
              "answer": 1,
              "why": {
                "right": "第 4 段说研究者看重她的专业知识，但有关发现的记述有时很少提及她。可推断有人用了她的见解却未公开致谢。",
                "wrong": ["A 停售后才出名：未提及。", "C 只有游客知道：与 visitors 和 researchers 都来参观/研究不符。", "D 所有收藏家都获同等认可：与 recognition was not shared equally 矛盾。"]
              }
            }
          ]
        }
      ]
    },
    {
      "key": "b",
      "title": "PART B · 语用",
      "subtitle": "时间状语从句",
      "drills": [
        {
          "title": "A. 时间状语从句 · 结构与常见连接词（12 题）",
          "prompt": "1. Hold the door open from the moment the first student enters ____ the last student walks through. Then close it.\n(A) before  (B) since  (C) until  (D) whenever\n2. The guided tour began at ten. We arrived at nine fifty, ten minutes ____ the tour began.\n(A) while  (B) before  (C) whenever  (D) until\n3. The printer took a full minute to print the map. ____ it was printing, Nina used that same minute to check the room list.\n(A) During  (B) After  (C) Before  (D) While\n4. The room suddenly went dark. ____ the lights went out, the students reached for their flashlights.\n(A) When  (B) Before  (C) Until  (D) During\n5. The snow melted a little more each day, and the stream rose at the same pace. ____ the snow melted, more water flowed into the stream.\n(A) Until  (B) During  (C) Before  (D) As\n6. Wait outside the gates. ____ they open, go straight in, one group at a time.\n(A) Until  (B) As soon as  (C) During  (D) Before\n7. ____ the new gym opened in 2018, the school has held a science night every spring.\n(A) While  (B) Before  (C) Since  (D) Until\n8. We never miss a chance to visit the nature center. ____ we have a free afternoon, we go there to watch the birds.\n(A) Whenever  (B) Before  (C) Until  (D) During\n9. I'll text you as soon as the train ____ the station.\n(A) will leave  (B) leaves  (C) left  (D) leaving\n10. Since she ____ to this city, she has made many new friends.\n(A) moves  (B) has moved  (C) moved  (D) is moving\n11. While the teacher ____ the experiment, the students were watching closely and taking notes.\n(A) is explaining  (B) was explaining  (C) has explained  (D) will explain\n12. Whenever my grandfather ____ us, he brings a bag of apples.\n(A) visits  (B) visited  (C) will visit  (D) visiting",
          "answer": "1 C until；2 B before；3 D While；4 A When；5 D As；6 B As soon as；7 C Since；8 A Whenever；9 B leaves；10 C moved；11 B was explaining；12 A visits",
          "note": "until 表动作持续到某点；before 表“在……之前”；while 接持续动作；when 引时间点；as 表两个变化同步；as soon as 表“一……就”；since 从句用一般过去时、主句用现在完成时；whenever 表习惯；主将从现；过去背景动作用过去进行时。"
        },
        {
          "title": "B. 将来时间中的“主将从现”（8 题）",
          "prompt": "1. When Noah ____ home tonight, he will feed the dog.\n(A) got  (B) getting  (C) will get  (D) gets\n2. As soon as the science fair ____, students can enter the gym.\n(A) will begin  (B) began  (C) begins  (D) would begin\n3. I will send you the report after I ____ the final page.\n(A) check  (B) checked  (C) will check  (D) am checked\n4. Wait until your group leader ____ you to begin.\n(A) told  (B) tells  (C) will tell  (D) telling\n5. The class will return to the lab when the safety light ____ green.\n(A) will turn  (B) turns  (C) turned  (D) turn\n6. We will start the video once everyone ____ ready.\n(A) be  (B) will be  (C) is  (D) was\n7. Please call me when you ____ the museum.\n(A) reached  (B) will reach  (C) would reach  (D) reach\n8. As soon as the teacher ____ the room, we can begin the experiment.\n(A) enters  (B) will enter  (C) entered  (D) entering",
          "answer": "1 D gets；2 C begins；3 A check；4 B tells；5 B turns；6 C is；7 D reach；8 A enters",
          "note": "when / as soon as / after / until / once 引导将来时间状语从句时，从句用一般现在时；主句可用 will、情态动词或祈使句。"
        },
        {
          "title": "C. when、while、as 用法对照（8 题）",
          "prompt": "1. While Ava ____ the model, her brother painted the signs.\n(A) building  (B) was building  (C) builds  (D) will build\n2. The lights went out while we ____ the experiment.\n(A) do  (B) doing  (C) were doing  (D) have done\n3. The guide was explaining the fossils when a student ____ a question.\n(A) asks  (B) will ask  (C) asking  (D) asked\n4. As the years ____, the museum’s collection grew.\n(A) passed  (B) passing  (C) pass  (D) will pass\n5. When the door opened, a cold wind ____ into the room.\n(A) blew  (B) blows  (C) will blow  (D) blowing\n6. The birds sang as the morning light ____ brighter.\n(A) growing  (B) grows  (C) will grow  (D) grew\n7. While Ben ____ the display, his partner tested the microphone.\n(A) arranges  (B) will arrange  (C) was arranging  (D) arranging\n8. The bell rang while the children ____ quietly.\n(A) have read  (B) were reading  (C) reading  (D) will read",
          "answer": "1 B was building；2 C were doing；3 D asked；4 A passed；5 A blew；6 D grew；7 C was arranging；8 B were reading",
          "note": "while 接过去进行时表示持续背景；when 常引出插入的短动作，用一般过去时；as 表两个变化同时发生。非谓语形式不能单独作从句谓语。"
        },
        {
          "title": "D. until 与 not ... until（8 题）",
          "prompt": "1. Please wait here until I ____ back.\n(A) will come  (B) came  (C) come  (D) coming\n2. I ____ my homework until 10 p.m. last night.\n(A) didn't finish  (B) finished  (C) have finished  (D) was finished\n3. The library ____ until 9 p.m. on weekdays.\n(A) opens  (B) closes  (C) stays open  (D) starts\n4. Not until the teacher came in ____ talking.\n(A) the students stopped  (B) stopped the students  (C) did the students stop  (D) the students did stop\n5. It was not until he got home ____ he realized he had lost his key.\n(A) when  (B) that  (C) then  (D) did\n6. Not until ____ did I find my phone.\n(A) did I check my bag  (B) I checked my bag  (C) checked I my bag  (D) check my bag\n7. She kept practicing until she ____ play the piece perfectly.\n(A) can  (B) will  (C) could  (D) has\n8. The meeting ____ until everyone has arrived.\n(A) won't begin  (B) will begin  (C) didn't begin  (D) began",
          "answer": "1 C come；2 A didn't finish；3 C stays open；4 C did the students stop；5 B that；6 B I checked my bag；7 C could；8 A won't begin",
          "note": "肯定句 until 配延续性动词；not ... until 表“直到……才”。Not until 放句首时主句倒装；It was not until ... that ... 是强调句型，that 后用陈述语序。"
        },
        {
          "title": "E. before / by the time / until 中的时态倒退（8 题）",
          "prompt": "1. By the time the firefighters arrived, the house ____ down.\n(A) burns  (B) has burned  (C) had burned  (D) will burn\n2. By the time you read this letter, I ____ for Paris.\n(A) will have left  (B) have left  (C) had left  (D) leave\n3. The meeting had already started before I ____ there.\n(A) get  (B) got  (C) have got  (D) will get\n4. Don't hand in the paper until you ____ it carefully.\n(A) will check  (B) checked  (C) had checked  (D) have checked\n5. She didn't go to bed until she ____ all the dishes.\n(A) has washed  (B) had washed  (C) will wash  (D) washes\n6. The guests will have left by the time we ____ the restaurant.\n(A) will reach  (B) reached  (C) reach  (D) had reached\n7. Please turn off the lights before you ____ the office.\n(A) leave  (B) will leave  (C) left  (D) had left\n8. We ____ in the hall until the rain had stopped.\n(A) stayed  (B) have stayed  (C) will stay  (D) stay",
          "answer": "1 C had burned；2 A will have left；3 B got；4 D have checked；5 B had washed；6 C reach；7 A leave；8 A stayed",
          "note": "by the time 指过去时用过去完成时，指将来时主句用将来完成时、从句用一般现在时；before / until 强调“先已完成”时可用完成时。"
        }
      ],
      "groups": [
        {
          "key": "b0",
          "label": "Exam practice · Basic · A Paper Bridge Challenge · Questions 1-8",
          "passageNote": "学校通知正文见原讲义，面板保留题干与解题逻辑",
          "questions": [
            {
              "n": 1,
              "q": "Before you ____ the bus, give Ms. Lee your permission slip.",
              "options": ["will board", "boarding", "boarded", "board"],
              "answer": 3,
              "why": {
                "right": "before 引出将来要做的事，时间从句用一般现在时 board。",
                "wrong": ["A will board：时间从句不用 will。", "B boarding：缺少谓语。", "C boarded：时态不符。"]
              }
            },
            {
              "n": 2,
              "q": "Remember ____ a packed lunch.",
              "options": ["to bring", "bring", "brought", "will bring"],
              "answer": 0,
              "why": {
                "right": "remember to do something 表示“记得去做某事”，用 to bring。",
                "wrong": ["B bring：remember 后不能直接接原形。", "C brought / D will bring：不符合 remember to do 搭配。"]
              }
            },
            {
              "n": 3,
              "q": "Each of the teams ____ a sheet of paper, two wooden blocks, and a scorecard.",
              "options": ["get", "getting", "gets", "have got"],
              "answer": 2,
              "why": {
                "right": "主语是 each of the teams，谓语跟单数的 each 一致，用 gets。",
                "wrong": ["A get / D have got：主谓不一致。", "B getting：缺少谓语。"]
              }
            },
            {
              "n": 4,
              "q": "Fold your paper into a bridge ____ can hold as many coins as possible.",
              "options": ["it can hold", "that can hold", "what can hold", "can hold"],
              "answer": 1,
              "why": {
                "right": "that 指前面的 bridge，在定语从句中作主语，that can hold 说明桥要承受的重量。",
                "wrong": ["A it can hold：两个句子直接拼接。", "C what can hold：what 不能引导定语从句。", "D can hold：缺关系词。"]
              }
            },
            {
              "n": 5,
              "q": "Once your bridge ____ in place, add one coin at a time to the middle.",
              "options": ["will be", "is", "being", "was"],
              "answer": 1,
              "why": {
                "right": "once 引出的时间从句用一般现在时，单数主语 bridge 与 is 搭配。",
                "wrong": ["A will be：时间从句不用 will。", "C being：不能作谓语。", "D was：与接下来的祈使句时间不一致。"]
              }
            },
            {
              "n": 6,
              "q": "On your scorecard, note how many coins ____ before it gave way.",
              "options": ["did your bridge hold", "held your bridge", "your bridge held", "your bridge holding"],
              "answer": 2,
              "why": {
                "right": "how many coins 引出宾语从句，从句按“主语 your bridge + 谓语 held”排列。",
                "wrong": ["A did your bridge hold：宾语从句不能用疑问语序。", "B held your bridge：语序颠倒。", "D your bridge holding：缺少谓语。"]
              }
            },
            {
              "n": 7,
              "q": "Can you make this bridge ____ than the first one?",
              "options": ["stronger", "strongest", "strongly", "strength"],
              "answer": 0,
              "why": {
                "right": "make + 宾语 + 形容词，后面有 than，用比较级 stronger。",
                "wrong": ["B strongest：最高级不能与 than 搭配。", "C strongly：副词不能作宾语补足语。", "D strength：名词不合结构。"]
              }
            },
            {
              "n": 8,
              "q": "After lunch, meet Ms. Lee by the main entrance at 1:30 ____ she can take attendance before we head back to school.",
              "options": ["even though", "unless", "as if", "so that"],
              "answer": 3,
              "why": {
                "right": "在门口集合是为了让老师返校前点名，so that 引出目的。",
                "wrong": ["A even though 尽管：不合逻辑。", "B unless 除非：语义不通。", "C as if 好像：不是目的。"]
              }
            }
          ]
        },
        {
          "key": "b1",
          "label": "Exam practice · Advanced · Listening In on a Bat Hunt · Questions 9-16",
          "passageNote": "科普文章正文见原讲义，面板保留题干与解题逻辑",
          "questions": [
            {
              "n": 9,
              "q": "Many of its calls are too high for human ears ____ without special equipment.",
              "options": ["detecting", "to detect", "detect", "detected"],
              "answer": 1,
              "why": {
                "right": "too ... for sb. to do 结构，for human ears 后接不定式 to detect。",
                "wrong": ["A detecting：不用于该结构。", "C detect：缺少不定式标记。", "D detected：被动形式不合语义。"]
              }
            },
            {
              "n": 10,
              "q": "____ the sound hits a moth, some of it bounces back to the bat as an echo.",
              "options": ["During", "Despite", "When", "Because of"],
              "answer": 2,
              "why": {
                "right": "the sound hits a moth 有主语和谓语，要用时间连词 When 引导从句。",
                "wrong": ["A During / B Despite / D Because of 都是介词，后面不能直接接完整句子。"]
              }
            },
            {
              "n": 11,
              "q": "The closer the moth is, ____ the echo returns.",
              "options": ["the sooner", "as soon", "the soonest", "so soon"],
              "answer": 0,
              "why": {
                "right": "the + 比较级 ..., the + 比较级 ... 表示“越……越……”，用 the sooner。",
                "wrong": ["B as soon：缺 the 且不是比较级结构。", "C the soonest：最高级。", "D so soon：不能与前面的 The closer 呼应。"]
              }
            },
            {
              "n": 12,
              "q": "By ____ the echoes from one call to the next, the bat can tell whether it is gaining on the moth.",
              "options": ["compares", "compared", "compare", "comparing"],
              "answer": 3,
              "why": {
                "right": "By 表示方式，是介词，后接动名词 comparing。",
                "wrong": ["A compares / C compare：介词后不能直接接谓语动词。", "B compared：过去分词不表示主动方式。"]
              }
            },
            {
              "n": 13,
              "q": "A moth can change direction in midair, ____ makes it a difficult target to follow.",
              "options": ["what", "it", "that", "which"],
              "answer": 3,
              "why": {
                "right": "逗号后用 which 引导非限制性定语从句，指代前面整件事。",
                "wrong": ["A what：不能引导定语从句。", "B it：两个句子直接拼接。", "C that：不能引导非限制性定语从句。"]
              }
            },
            {
              "n": 14,
              "q": "As the bat ____ in on the moth, it calls faster and faster.",
              "options": ["closing", "close", "closes", "will close"],
              "answer": 2,
              "why": {
                "right": "as 在此表示“随着”，空格需要谓语；本文用一般现在时描述捕猎过程，the bat 是单数，用 closes。",
                "wrong": ["A closing：缺少谓语。", "B close：主谓不一致。", "D will close：与全文一般现在时描述不符。"]
              }
            },
            {
              "n": 15,
              "q": "Play the recording at a much lower speed, and the individual calls ____ as a series of clicks.",
              "options": ["can hear", "can be heard", "are hearing", "have heard"],
              "answer": 1,
              "why": {
                "right": "主语 calls 是被听到的声音，用情态动词被动语态 can be heard。",
                "wrong": ["A can hear：calls 不能发出“听”的动作。", "C are hearing / D have heard：都是主动语态，语义不通。"]
              }
            },
            {
              "n": 16,
              "q": "You can hear the bat make its move, but the buzz alone won’t tell you ____ the moth.",
              "options": ["whether it caught", "whether did it catch", "did it catch", "whether it catching"],
              "answer": 0,
              "why": {
                "right": "表达“它是否抓到了飞蛾”，宾语从句用 whether + 陈述语序 it caught。",
                "wrong": ["B whether did it catch：宾语从句不能用疑问语序。", "C did it catch：缺 whether 且语序错误。", "D whether it catching：缺少谓语。"]
              }
            }
          ]
        }
      ]
    }
  ]
}
