/* 카드 읽기 문장 만들기(카드 HTML → 한글 읽기) — 사용자의 읽기 규칙(say.py · say_part.py, 2026-12-06 판)을 옮긴 것.
 * 사전(낱말·단위·발음)은 같은 규칙 묶음에서 꺼낸 그대로 아래 SD 에 들어 있다.
 * 쓰기: BKsay.q(질문 HTML), BKsay.a(답 HTML) → 읽기 문장(‖ 는 1초 쉼, 문장 끝 0.5초) */
(function () {
  'use strict';
  var SD = {"WORDS": {"Fire plume": "파이어 플룸", "plume": "플룸", "Plume": "플룸", "Ceiling jet flow": "실링 제트 플로우", "Ceiling Jet": "실링 제트", "Wall Jet": "월 제트", "Flashover": "플래시오버", "flashover": "플래시오버", "Pre-flashover": "프리 플래시오버", "Post-flashover": "포스트 플래시오버", "F.O": "플래시오버", "Tracking": "트래킹", "Graphite": "그래파이트", "Heskestad": "헤스케스타드", "McCaffrey": "맥카프리", "Thomas": "토마스", "Babrauskas": "바브라우스카스", "Alpert correlation": "알퍼트 상관식", "Alpert": "알퍼트", "Zabetakis": "자베타키스", "Lambert-Beer": "람베르트 비어", "Stefan-Boltzmann": "스테판 볼츠만", "Newton": "뉴턴", "Fourier": "푸리에", "Prandtl number": "프란틀 수", "Prandtl": "프란틀", "Fick's law": "픽스 법칙", "Fick’s law": "픽스 법칙", "Ficks law": "픽스 법칙", "Thornton": "손턴", "Jones": "존스", "Mechanism": "메커니즘", "Ultra fast": "울트라 패스트", "Ultra Fast": "울트라 패스트", "Ultrafast": "울트라 패스트", "Fast": "패스트", "Medium": "미디엄", "Slow": "슬로", "Relay": "릴레이", "Air gun": "에어 건", "Inerting": "이너팅", "Panic": "패닉", "smoke logging": "스모크 로깅", "Hole": "홀", "Dry powder": "드라이 파우더", "Initial fire": "이니셜 파이어", "Growth": "그로스", "Fully developed": "풀리 디벨롭드", "Decay": "디케이", "Halon": "할론", "ceiling jet flow": "실링 제트 플로우", "Ceiling": "실링", "jet": "제트", "flow": "플로", "Fire": "파이어", "fire": "파이어", "and": "앤드", "Wall": "월", "Jet": "제트", "Static Electricity": "스태틱 일렉트리서티", "Active": "액티브", "Passive": "패시브", "or": "또는", "at": "앳", "log": "로그", "ln": "엘엔", "Smoke Stratification": "스모크 스트래티피케이션", "Confined": "컨파인드", "Horizontal": "호리존틀", "flame": "플레임", "Height": "하이트", "Schedule": "스케줄", "Width": "위스", "ratio": "레이쇼", "tan": "탄젠트", "Circuit": "서킷", "Fault": "폴트", "Interrupters": "인터럽터스", "Windows": "윈도우즈", "max": "맥스", "Wind": "윈드", "effect": "이펙트", "Piston": "피스톤", "Stack": "스택", "Buoyancy": "부오이언시", "Expansion": "익스팬션", "Car": "카", "Air": "에어", "hole": "홀", "Zoning": "조닝", "Klote": "클로트", "Tamura": "타무라", "Gas": "가스", "Pivot": "피벗", "TPS": "티피에스", "EPS": "이피에스", "EN": "이엔", "Compartment": "컴파트먼트", "Model": "모델", "Zone": "존", "Field": "필드", "Detector": "디텍터", "Response": "리스폰스", "Endurance": "인듀어런스", "BRI": "비알아이", "FASTLite": "패스트라이트", "JASMINE": "재스민", "DETACT": "디텍트", "QS": "큐에스", "JET": "제트", "LAVENT": "라벤트", "SPRINK": "스프링크", "Simulex": "시뮬렉스", "CIRCON": "서콘", "RCCON": "알씨콘", "FIRES": "파이어스", "TASEF": "타세프", "PyroSim": "파이로심", "Thunderhead": "썬더헤드", "Engineering": "엔지니어링", "DOS": "도스", "WINDOW": "윈도우", "CAD": "캐드", "Smoke": "스모크", "view": "뷰", "View": "뷰", "Navigation": "내비게이션", "dxf": "디엑스에프", "gif": "지프", "png": "피엔지", "tif": "티프", "input": "인풋", "Input": "인풋", "Import": "임포트", "Copy": "카피", "Move": "무브", "Rotate": "로테이트", "Scale": "스케일", "Reynolds": "레이놀즈", "Averaged": "애버리지드", "Navier": "나비에", "Stokes": "스토크스", "Large": "라지", "Eddy": "에디", "Simulation": "시뮬레이션", "Direct": "다이렉트", "Numerical": "뉴메리컬", "NIST": "니스트", "RANS": "랜스", "LES": "엘이에스", "DNS": "디엔에스", "IES": "아이이에스", "Ltd": "리미티드", "Greenwich": "그리니치", "Univ": "유니버시티", "Non": "논", "Semi": "세미", "Coupling": "커플링", "Heating": "히팅", "Ventilating": "벤틸레이팅", "Conditioning": "컨디셔닝", "Plug": "플러그", "holing": "홀링", "HVAC": "에이치브이에이씨", "Arson": "아슨", "Integrity": "인테그리티", "LPG": "엘피지", "Time": "타임", "line": "라인", "Required": "리콰이어드", "Safe": "세이프", "Available": "어베일러블", "Building": "빌딩", "EXODUS": "엑소더스", "SIMULEX": "시뮬렉스", "Pathfinder": "패스파인더", "EVAC": "이백", "CFAST": "씨패스트", "FDS": "에프디에스", "Pyrosim": "파이로심", "Smartfire": "스마트파이어", "Door": "도어", "Hand": "핸드", "book": "북", "Protection": "프로텍션", "Performance": "퍼포먼스", "Based": "베이스드", "Design": "디자인", "base": "베이스", "dead": "데드", "Leapfrog": "리프프로그", "Poke": "포크", "Through": "스루", "through": "스루", "Open": "오픈", "Type": "타입", "Cable": "케이블", "Shaft": "샤프트", "size": "사이즈", "stop": "스톱", "point": "포인트", "Exit": "엑시트", "Access": "액세스", "Discharge": "디스차지", "Means": "민즈", "of": "오브", "Egress": "이그레스", "Steel": "스틸", "Michelson": "마이켈슨", "Heat": "히트", "Sink": "싱크", "Dead": "데드", "end": "엔드", "Common": "커먼", "path": "패스", "Coanda": "코안다", "Dot": "도트", "dot": "도트", "Dab": "댑", "Ribbon": "리본", "Fiber": "파이버", "Total": "토탈", "Released": "릴리스드", "Peak": "피크", "Release": "릴리스", "Rate": "레이트", "Average": "애버리지", "Production": "프로덕션", "Data": "데이터", "Fan": "팬", "Class": "클래스", "II": "투", "ft": "피트", "Paschen's Law": "파센의 법칙", "Paschen’s Law": "파센의 법칙", "Stoke's law": "스토크스 법칙", "Stoke’s law": "스토크스 법칙", "Stoke's": "스토크스", "Stoke’s": "스토크스", "Fick's": "픽스", "Fick’s": "픽스", "Fick": "픽", "van der Waals": "반 데르 발스", "Zukoski number": "주코스키 수", "Shon-Bustion": "숀 버스티언", "Burgess-Wheeler": "버제스 휠러", "Auto ignition": "오토 이그니션", "Piloted ignition": "파일럿티드 이그니션", "ignition": "이그니션", "Angled": "앵글드", "Arrhenius": "아레니우스", "Auto": "오토", "Back": "백", "Balance": "밸런스", "Blow": "블로우", "off": "오프", "Body": "바디", "body": "바디", "Burgess": "버제스", "Wheeler": "휠러", "Burning": "버닝", "material": "머티리얼", "Bustion": "버스티언", "Shon": "숀", "Chain": "체인", "reaction": "리액션", "Clark": "클라크", "Clear": "클리어", "beam": "빔", "Combined": "컴바인드", "Conduction": "컨덕션", "Cone": "콘", "Convection": "컨벡션", "Cube": "큐브", "Cylinder": "실린더", "Dark": "다크", "smoke": "스모크", "Distance": "디스턴스", "Drag": "드래그", "coefficient": "코에피션트", "Dulong": "뒬롱", "Effect": "이펙트", "Ember": "엠버", "Fail": "페일", "safe": "세이프", "Flaming": "플레이밍", "mode": "모드", "Flammability": "플래머빌리티", "diagram": "다이어그램", "Fool": "풀", "proof": "프루프", "Glowing": "글로잉", "combustion": "컴버스천", "Grid": "그리드", "Half": "하프", "Sphere": "스피어", "sphere": "스피어", "Value": "밸류", "Higher": "하이어", "Lower": "로어", "Hilado": "힐라도", "Hinkley": "힝클리", "Incomplete": "인컴플리트", "Index": "인덱스", "Limited": "리미티드", "Oxygen": "옥시전", "Insulation": "인슐레이션", "Lifting": "리프팅", "Long": "롱", "Short": "쇼트", "Loop": "루프", "Maximum": "맥시멈", "range": "레인지", "Neutral": "뉴트럴", "Normal": "노멀", "stack": "스택", "Reverse": "리버스", "Overall": "오버롤", "Transfer": "트랜스퍼", "Pool": "풀", "Pump": "펌프", "Purging": "퍼징", "Quenching": "퀜칭", "Radiation": "래디에이션", "Risk": "리스크", "Single": "싱글", "Semenov": "세묘노프", "Separated": "세퍼레이티드", "Skipping": "스키핑", "Soaking": "소킹", "Soot": "수트", "soot": "수트", "Spark": "스파크", "Streamlined": "스트림라인드", "Tars": "타르스", "Terra": "테라", "Thermal": "서멀", "diffusivity": "디퓨시비티", "inertia": "이너셔", "Twist": "트위스트", "pair": "페어", "Very": "베리", "light": "라이트", "Backdraft": "백드래프트", "Core": "코어", "Flameover": "플레임오버", "Intensity": "인텐시티", "Load": "로드", "Outer": "아우터", "Parameter": "파라미터", "Ventilation": "벤틸레이션", "Piercing": "피어싱", "nozzle": "노즐", "Rollover": "롤오버", "Severity": "시비어리티", "ball": "볼", "system": "시스템", "Beer": "비어", "Boltzmann": "볼츠만", "Familiar": "퍼밀리어", "Unfamiliar": "언퍼밀리어", "Lambert": "람베르트", "Stefan": "스테판", "Turn": "턴", "Zukoski": "주코스키", "number": "넘버", "cos": "코사인", "sin": "사인", "exp": "익스포넨셜", "gram": "그램", "law": "법칙", "Law": "로", "ton": "톤", "actual": "액추얼", "stoich": "스토이크", "correlation": "상관식", "phenomenon": "현상", "Wetting": "웨팅", "agent": "에이전트", "Yellow": "옐로", "tip": "팁", "Heat capacity": "히트 커패시티", "capacity": "커패시티", "Ultra-fast": "울트라 패스트", "Spark-Ember": "스파크 엠버", "Single-Risk": "싱글 리스크", "Half-body": "하프 바디", "Half-sphere": "하프 스피어", "kmol": "킬로몰", "Barricades": "바리케이드", "Barrier": "배리어", "barrier": "배리어", "Blast walls": "블래스트 월스", "Blast": "블래스트", "walls": "월스", "Breather valve": "브리더 밸브", "Breather": "브리더", "valve": "밸브", "Chapman": "채프먼", "Jouguet": "주게", "Containment": "컨테인먼트", "containment": "컨테인먼트", "Drain": "드레인", "Explosion": "익스플로전", "explosion": "익스플로전", "Good": "굿", "Fair": "페어", "Poor": "푸어", "Flame arrestor": "플레임 어레스터", "Flame": "플레임", "arrestor": "어레스터", "Flare stack": "플레어 스택", "Flare": "플레어", "Flashing": "플래싱", "flashing": "플래싱", "For": "포", "Smooth": "스무드", "Tubes": "튜브스", "Full": "풀", "GUIDE": "가이드", "KOSHA": "코샤", "Hazard": "해저드", "House keeping": "하우스 키핑", "House": "하우스", "keeping": "키핑", "Rankin": "랭킨", "Hugoniot": "휴고니어", "Ignition curve": "이그니션 커브", "Ignition": "이그니션", "curve": "커브", "Isolated": "아이솔레이티드", "Isolation": "아이솔레이션", "Mesh": "메시", "Mixing": "믹싱", "Rapid": "래피드", "Phase": "페이즈", "Transition": "트랜지션", "Safety": "세이프티", "Sight glass": "사이트 글라스", "Sight": "사이트", "glass": "글라스", "Splash": "스플래시", "Spray": "스프레이", "System": "시스템", "suppression": "서프레션", "venting": "벤팅", "tank": "탱크", "total": "토탈", "Vol": "볼", "ZONE": "존", "DIVISION": "디비전", "Zener": "제너", "PUBL": "퍼블", "Fire ball": "파이어 볼", "Pool fire": "풀 파이어", "Flash": "플래시", "Torch": "토치", "Boil": "보일", "over": "오버", "Slop": "슬롭", "Froth": "프로스", "VCE": "브이씨이", "Threshold": "스레숄드", "Limit": "리밋", "Values": "밸류스", "Weighted": "웨이티드", "concentration": "컨센트레이션", "Term": "텀", "Exposure": "익스포저", "value": "밸류", "Emergency": "이머전시", "Planning": "플래닝", "Guideline": "가이드라인", "Vapor": "베이퍼", "Allowable": "얼라우어블", "Concentration": "컨센트레이션", "Fractional": "프랙셔널", "Effective": "이펙티브", "Doses": "도즈스", "Haber": "하버", "Ionic": "아이오닉", "bonding": "본딩", "Covalent": "코밸런트", "covalent": "코밸런트", "Hydrogen": "하이드로젠", "Coordinate": "코디네이트", "Electronegativity": "일렉트로네거티비티", "Octet": "옥텟", "rule": "룰", "Monomer": "모노머", "Polymer": "폴리머", "Globally": "글로벌리", "harmonized": "하모나이즈드", "Classification": "클래시피케이션", "classification": "클래시피케이션", "Labelling": "라벨링", "labelling": "라벨링", "chemicals": "케미컬스", "Danger": "데인저", "Warning": "워닝", "CODE": "코드", "Material": "머티리얼", "Sheet": "시트", "Thermite": "테르밋", "Radiographic": "레이디오그래픽", "Ultrasonic": "울트라소닉", "Magnetic": "마그네틱", "particle": "파티클", "Penetrating": "페너트레이팅", "Test": "테스트", "Lamination": "라미네이션", "Checklist": "체크리스트", "Check": "체크", "list": "리스트", "One": "원", "Point": "포인트", "Dow": "다우", "Mond": "몬드", "Indices": "인디시스", "What": "왓", "if": "이프", "Tool": "툴", "Box": "박스", "Meeting": "미팅", "Consequence": "컨시퀀스", "Probability": "프로버빌리티", "Human": "휴먼", "error": "에러", "analysis": "애널리시스", "Analysis": "애널리시스", "Defense": "디펜스", "Depth": "뎁스", "Functions": "펑션스", "Hopkinson": "홉킨슨", "Instrumented": "인스트루먼티드", "Layer": "레이어", "List": "리스트", "Machine": "머신", "Man": "맨", "Management": "매니지먼트", "Media": "미디어", "Multiple": "멀티플", "Of": "오브", "Pellet": "펠릿", "Process": "프로세스", "Scaling": "스케일링", "barriers": "배리어스", "down": "다운", "in": "인", "levels": "레벨스", "protection": "프로텍션", "safety": "세이프티", "shut": "셧", "psig": "피에스아이지", "Minimum": "미니멈", "maximum": "맥시멈", "experimental": "익스페리멘털", "gap": "갭", "Tube": "튜브", "zener": "제너", "Output": "아웃풋", "Collector": "컬렉터", "Emitter": "이미터", "Fuse": "퓨즈", "Smoldering": "스몰더링", "Combustion": "컴버스천", "Surface": "서피스", "time": "타임", "Agent": "에이전트", "FO": "에프오", "ASET": "에이셋", "RSET": "알셋", "Grashof": "그라쇼프", "Dose": "도스", "emissivity": "이미시비티", "fast": "패스트", "flux": "플럭스", "heat": "히트", "medium": "미디엄", "rate": "레이트", "slow": "슬로", "ultrafast": "울트라패스트", "yield": "일드", "Pre": "프리", "Post": "포스트", "Level": "레벨", "released": "릴리스드", "peak": "피크", "average": "애버리지", "production": "프로덕션", "heater": "히터", "effective": "이펙티브", "to": "투", "Bouguer's": "부게르", "Bouguer": "부게르", "cantilever": "캔틸레버", "spandrel": "스팬드럴", "Mc Caffrey": "맥카프리", "Leap": "립", "Frog": "프로그", "fool": "풀", "post": "포스트", "passive": "패시브", "active": "액티브", "pre": "프리", "draft": "드래프트", "release": "릴리스", "Over": "오버", "Ball": "볼", "full": "풀", "scale": "스케일", "test": "테스트", "Size": "사이즈", "Duct": "덕트", "duct": "덕트", "Pit": "피트", "Social": "소셜", "Overhead": "오버헤드", "Capital": "캐피털", "tool": "툴", "Program": "프로그램", "Sprinkler": "스프링클러", "factor": "팩터", "Line": "라인", "critical": "크리티컬", "escape": "이스케이프", "travel": "트래블", "delay": "딜레이", "detection": "디텍션", "COUPLING": "커플링", "Interlocking": "인터로킹", "Interlock": "인터록", "Error": "에러", "human": "휴먼", "Dry": "드라이", "Powder": "파우더", "Clean": "클린", "Tank": "탱크", "Proof": "프루프", "Review": "리뷰", "Assessment": "어세스먼트", "Matrix": "매트릭스", "Hazop": "에이치에이제트오피", "special": "스페셜", "Flammable": "플래머블", "guide": "가이드", "Identification": "아이덴티피케이션", "Frequency": "프리퀀시", "Information": "인포메이션", "Modeling": "모델링", "Construction": "컨스트럭션", "what": "왓", "check": "체크", "risk": "리스크", "for": "포", "fee": "피", "Fee": "피", "general": "제너럴", "contractor": "컨트랙터", "sub": "서브", "Project": "프로젝트", "Rebit": "레빗", "Archi": "아키", "Micro": "마이크로", "station": "스테이션", "Customization": "커스터마이제이션", "Guide": "가이드", "Library": "라이브러리", "engineering": "엔지니어링", "cost": "코스트", "Cost": "코스트", "function": "펑션", "Idea": "아이디어", "life": "라이프", "Life": "라이프", "cycle": "사이클", "Cycle": "사이클", "Grazed": "그레이즈드", "Glass": "글라스", "Riffle": "리플", "mark": "마크", "Waller": "월러", "Conchoidal": "콘코이달", "fracture": "프랙처", "Cobweb": "코브웹", "Quality": "퀄리티", "Delivery": "딜리버리", "Environment": "인바이런먼트", "Froude": "프루드", "Mach": "마하", "Nusselt": "누셀트", "Plandle": "플란틀", "biot": "비오트", "Weber": "웨버", "Euler": "오일러", "Darcy": "달시", "Weisbach": "바이스바흐", "Hazen": "하젠", "Williams": "윌리엄스", "class": "클래스", "Foam": "폼", "Limiting": "리미팅", "Sandbed": "샌드베드", "Anode": "애노드", "Cathode": "캐소드", "anode": "애노드", "cathode": "캐소드", "Cavitation": "캐비테이션", "cavitation": "캐비테이션", "Lock": "록", "Pass": "패스", "pass": "패스", "Pipe": "파이프", "pipe": "파이프", "Trip": "트립", "trip": "트립", "Hydrostatic": "하이드로스태틱", "Preaction": "프리액션", "Flushing": "플러싱", "flushing": "플러싱", "Surge": "서지", "Surging": "서징", "Binding": "바인딩", "binding": "바인딩", "Double": "더블", "Diff": "디프", "diff": "디프", "wheel": "휠", "pump": "펌프", "Pneumatic": "뉴매틱", "priming": "프라이밍", "grease": "그리스", "griddle": "그리들", "Joukowsky": "주코프스키", "Energy": "에너지", "Modification": "모디피케이션", "LOOP": "루프", "Flange": "플랜지", "Flow": "플로", "fail": "페일", "fryer": "프라이어", "Hood": "후드", "hammering": "해머링", "Annually": "애뉴얼리", "Standard": "스탠다드", "Self": "셀프", "Systems": "시스템스", "Installation": "인스톨레이션", "inverter": "인버터", "Range": "레인지", "Chapter": "챕터", "chamber": "챔버", "Vane": "베인", "deep": "딥", "definition": "데피니션", "Differential": "디퍼렌셜", "Weekly": "위클리", "Water": "워터", "fat": "팻", "top": "톱", "wok": "웍", "dry": "드라이", "the": "더", "Fly": "플라이", "By": "바이", "by": "바이", "Deflector": "디플렉터", "deflector": "디플렉터", "response": "리스폰스", "Special": "스페셜", "Clapper": "클래퍼", "Priming": "프라이밍", "water": "워터", "Accelerator": "액셀러레이터", "Exhaustor": "익조스터", "Exhauster": "익조스터", "Quick": "퀵", "opening": "오프닝", "device": "디바이스", "Interlocked": "인터락트", "interlocked": "인터락트", "None": "논", "Tree": "트리", "tournament": "토너먼트", "schedule": "스케줄", "method": "메서드", "loop": "루프", "skipping": "스키핑", "Baffle": "배플", "plate": "플레이트", "Rack": "랙", "rack": "랙", "Cold": "콜드", "soldering": "솔더링", "Soldering": "솔더링", "Shadow": "섀도", "Transit": "트랜싯", "In": "인", "High": "하이", "piled": "파일드", "storage": "스토리지", "grid": "그리드", "Floating": "플로팅", "roof": "루프", "Seal": "실", "Ring": "링", "spray": "스프레이", "foam": "폼", "trough": "트로프", "tube": "튜브", "Overflow": "오버플로", "Twin": "트윈", "twin": "트윈", "TWIN": "트윈", "print": "프린트", "flexible": "플렉서블", "groove": "그루브", "joint": "조인트", "rigid": "리지드", "type": "타입", "buckling": "버클링", "offset": "오프셋", "mist": "미스트", "Clogging": "클로깅", "Compatible": "컴패터블", "Chemical": "케미컬", "Complete": "컴플리트", "Displacement": "디스플레이스먼트", "Free": "프리", "Efflux": "이플럭스", "No": "넘버", "no": "노", "discharge": "디스차지", "soaking": "소킹", "Hold": "홀드", "Descend": "디센드", "Interface": "인터페이스", "interface": "인터페이스", "Mode": "모드", "fan": "팬", "Puff": "퍼프", "pencil": "펜슬", "enclosure": "인클로저", "integrity": "인테그리티", "Redundancy": "리던던시", "redundancy": "리던던시", "design": "디자인", "Reserve": "리저브", "reserve": "리저브", "main": "메인", "Main": "메인", "Solenoid": "솔레노이드", "Extended": "익스텐디드", "lockout": "록아웃", "pressure": "프레셔", "vent": "벤트", "program": "프로그램", "Extinguishing": "익스팅귀싱", "observed": "옵저브드", "Observed": "옵저브드", "adverse": "어드버스", "Adverse": "어드버스", "level": "레벨", "lowest": "로웨스트", "Lowest": "로웨스트", "Observable": "옵저버블", "low": "로", "ice": "아이스", "cellulose": "셀룰로스", "door": "도어", "Multiblade": "멀티블레이드", "Airfoil": "에어포일", "Loaded": "로디드", "Radial": "레이디얼", "Turbo": "터보", "Propeller": "프로펠러", "cooling": "쿨링", "tower": "타워", "Testing": "테스팅", "Adjusting": "어저스팅", "Balancing": "밸런싱", "coupling": "커플링", "Oil": "오일", "CONTAMW": "콘탐 더블유", "plugholing": "플러그홀링", "surging": "서징", "overload": "오버로드", "grade": "그레이드", "layering": "레이어링", "Hot": "핫", "GAS": "가스", "FAN": "팬", "Yes": "예스", "Aspect": "애스펙트", "Sirocco": "시로코", "Volume": "볼륨", "damper": "댐퍼", "addressing": "어드레싱", "alarm": "알람", "alone": "얼론", "Analog": "아날로그", "Antistokes": "안티스토크스", "Base": "베이스", "cd": "칸델라", "client": "클라이언트", "cloud": "클라우드", "Coding": "코딩", "Control": "컨트롤", "Digital": "디지털", "Display": "디스플레이", "Ethyl": "에틸", "false": "폴스", "Filter": "필터", "Flicker": "플리커", "flicker": "플리커", "Hz": "헤르츠", "MHz": "메가헤르츠", "Intelligent": "인텔리전트", "Isolate": "아이솔레이트", "lamp": "램프", "Laser": "레이저", "listed": "리스티드", "Malicious": "멀리셔스", "Master": "마스터", "Mie": "미", "mmAq": "밀리미터 아쿠아", "Network": "네트워크", "noise": "노이즈", "nuisance": "뉴슨스", "Nuisance": "뉴슨스", "objects": "오브젝츠", "panel": "패널", "Pathway": "패스웨이", "PbSe": "피비에스이", "Peer": "피어", "peer": "피어", "peltier": "펠티어", "Plant": "플랜트", "polling": "폴링", "pulse": "펄스", "Quantizing": "퀀타이징", "Sampling": "샘플링", "sampling": "샘플링", "Scattering": "스캐터링", "seebeck": "제벡", "Sensing": "센싱", "shielded": "실디드", "slave": "슬레이브", "spot": "스폿", "stand": "스탠드", "Stand": "스탠드", "Standalone": "스탠드얼론", "stokes": "스토크스", "Survivability": "서바이버빌리티", "sus": "서스", "tron": "트론", "twisted": "트위스티드", "Unintended": "언인텐디드", "Unintentional": "언인텐셔널", "Unknown": "언노운", "unwanted": "언원티드", "wire": "와이어", "xenon": "제논", "OR": "오어", "Harmonic": "하모닉", "Dynamic": "다이내믹", "Static": "스태틱", "Induction": "인덕션", "clutch": "클러치", "Grading": "그레이딩", "slot": "슬롯", "Dummy": "더미", "Battery": "배터리", "CELL": "셀", "Power": "파워", "Conversion": "컨버전", "Residual": "레지듀얼", "current": "커런트", "surge": "서지", "protector": "프로텍터", "metal": "메탈", "oxide": "옥사이드", "varistor": "배리스터", "sidactor": "사이닥터", "End": "엔드", "Tap": "탭", "GHz": "기가헤르츠", "ohm": "옴", "Interactive": "인터랙티브", "Critical": "크리티컬", "Flux": "플럭스", "Arc": "아크", "ZERO": "제로", "Bernoulli's Equation": "베르누이 이퀘이션", "Reducing": "리듀싱", "Pitot": "피토", "column": "컬럼", "Setting": "세팅", "Orifice": "오리피스", "Venturi": "벤츄리", "Volute": "볼류트", "Turbine": "터빈", "meter": "미터", "Meter": "미터", "header": "헤더", "supply": "서플라이", "connection": "커넥션", "stacking": "스태킹", "cell": "셀", "Faraday": "패러데이", "difference": "디퍼런스", "Doppler": "도플러", "hammer": "해머", "Helmholtz": "헬름홀츠", "Pulley": "풀리", "Cycling": "사이클링", "relief": "릴리프", "Affinity": "어피니티", "Thoma": "토마", "Head": "헤드", "drop": "드롭", "Anti": "안티", "vortex": "보텍스", "Packing": "패킹", "packing": "패킹", "box": "박스", "Mechanical": "메커니컬", "seal": "실", "Gland": "글랜드", "Specific": "스페시픽", "speed": "스피드", "Corrosion": "코로전", "corrosion": "코로전", "Pourbaix": "푸르베", "Diagram": "다이어그램", "Cathodic": "캐소딕", "Selective": "셀렉티브", "Crevice": "크레비스", "Intergranular": "인터그래뉼러", "Fretting": "프레팅", "Galvanic": "갈바닉", "Stress": "스트레스", "Pitting": "피팅", "Coating": "코팅", "Stainless": "스테인리스", "Sensitizing": "센시타이징", "stabilized": "스태빌라이즈드", "Annealing": "어닐링", "Microbiologically": "마이크로바이올로지컬리", "Influenced": "인플루언스드", "Cleaning": "클리닝", "Groove": "그루브", "Lining": "라이닝", "Gasket": "개스킷", "Chlorinated": "클로리네이티드", "Poly": "폴리", "Vinyl": "바이닐", "Chloride": "클로라이드", "Prandtle": "프란틀", "Biot": "비오", "Richardson": "리처드슨", "Schmidt": "슈미트", "Lewis": "루이스", "Stanton": "스탠턴", "Nature": "네이처", "Forced": "포스드", "Mixed": "믹스드", "convection": "컨벡션", "Antifreeze": "안티프리즈", "Thickening": "시크닝", "Emulsifier": "이멀시파이어", "stream": "스트림", "Gelgard": "겔가드", "Extinguishment": "익스팅귀시먼트", "conducted": "컨덕티드", "stored": "스토어드", "Law of Viscosity": "로 오브 비스코시티", "Viscosity": "비스코시티", "tension": "텐션", "Newtonian": "뉴토니언", "fluid": "플루이드", "Boundary": "바운더리", "Separation": "세퍼레이션", "Wake": "웨이크", "Wet": "웨트", "AGENT": "에이전트", "STORAGE": "스토리지", "CYLINDER": "실린더", "RELEASING": "릴리징", "MECHANISM": "메커니즘", "AUTOMATIC": "오토매틱", "DETECTION": "디텍션", "NOZZLES": "노즐스", "SUPPLY": "서플라이", "PIPING": "파이핑", "REMOTE": "리모트", "MANUAL": "매뉴얼", "RELEASE": "릴리스", "STATION": "스테이션", "FUEL": "퓨얼", "SHUT": "셧", "OFF": "오프", "HAND": "핸드", "PORTABLE": "포터블", "FIRE": "파이어", "EXTINGUISHER": "익스팅귀셔", "Equivalent": "이퀴벌런트", "Hardy": "하디", "Cross": "크로스", "Method": "메서드", "Valve": "밸브", "Fitting": "피팅", "Elbow": "엘보", "Tee": "티", "Table": "테이블", "Sch": "스케줄", "Minor": "마이너", "loss": "로스", "Bernoulli’s Equation": "베르누이 이퀘이션", "Absolute": "앱솔루트", "Pressure": "프레셔", "Gauge": "게이지", "Hagen": "하겐", "Poiseuille": "푸아죄유", "Fanning": "패닝", "Vena": "베나", "contracta": "콘트랙타", "Grade": "그레이드", "Hydraulic": "하이드롤릭", "gradient": "그레이디언트", "Drum": "드럼", "Virtual": "버추얼", "Conductivity": "컨덕티비티", "Factor": "팩터", "sprinkler": "스프링클러", "Fusible": "퓨저블", "element": "엘리먼트", "bulb": "벌브", "Bulb": "벌브", "Upright": "업라이트", "upright": "업라이트", "Pendent": "펜던트", "pendent": "펜던트", "Conventional": "컨벤셔널", "Flat": "플랫", "Sidewall": "사이드월", "Flush": "플러시", "Resessed": "리세스드", "Concealed": "컨실드", "On": "온", "Off": "오프", "orifice": "오리피스", "Coated": "코티드", "with": "위드", "shield": "실드", "coverage": "커버리지", "Application": "애플리케이션", "Density": "덴시티", "Area": "에어리어", "Delivered": "딜리버드", "Actual": "액추얼", "Part": "파트", "Frame": "프레임", "Brass": "브라스", "Holder": "홀더", "Out": "아웃", "Inlet": "인렛", "Copper": "코퍼", "Cap": "캡", "Plunger": "플런저", "window": "윈도우", "sprinklers": "스프링클러스", "severity": "시비어리티", "Light": "라이트", "Moderate": "모더레이트", "Severe": "시비어", "cornice": "코니스", "Cornice": "코니스", "Vortex": "보텍스", "Lodgement": "로지먼트", "Recessed": "리세스드", "baffle": "배플", "pocket": "포켓", "gallons": "갤런", "Latch": "래치", "Compressor": "컴프레서", "columning": "컬럼잉", "Slurry": "슬러리", "RANGE": "레인지", "DIFF": "디프", "OPEN": "오픈", "CLOSE": "클로즈", "Foot": "풋", "Indicator": "인디케이터", "Three": "쓰리", "times": "타임스", "correcting": "코렉팅", "Ordinary": "오디너리", "hazard": "해저드", "Extra": "엑스트라", "Code": "코드", "Nothing": "낫싱", "All": "올", "Limitations": "리미테이션스", "Gird": "그리드", "Isolator": "아이솔레이터", "Absorption": "앱솝션", "Additives": "애디티브스", "Any": "애니", "Biocide": "바이오사이드", "Curbing": "커빙", "Diking": "다이킹", "Dilution": "딜루션", "dilution": "딜루션", "Ditches": "디치스", "Drop": "드롭", "Emulsification": "이멀시피케이션", "Enclosed": "인클로즈드", "Frothing": "프로싱", "Handbook": "핸드북", "Impoundment": "임파운드먼트", "Kinetic": "키네틱", "Methods": "메서즈", "Objectives": "오브젝티브스", "Other": "아더", "Portion": "포션", "Prevention": "프리벤션", "Radiant": "레이디언트", "Smothering": "스머더링", "Underground": "언더그라운드", "attenuation": "어테뉴에이션", "burning": "버닝", "characteristics": "캐릭터리스틱스", "combination": "컴비네이션", "density": "덴시티", "displacement": "디스플레이스먼트", "distribution": "디스트리뷰션", "drains": "드레인스", "extraction": "익스트랙션", "factors": "팩터스", "film": "필름", "momentum": "모멘텀", "produced": "프로듀스드", "runoff": "런오프", "steam": "스팀", "trenches": "트렌치스", "Ratio": "레이쇼", "Alcohol": "알코올", "Aqueous": "아큐어스", "Automatic": "오토매틱", "automatic": "오토매틱", "Cascade": "캐스케이드", "Compressed": "컴프레스드", "Deluge": "델류지", "Electronically": "일렉트로니컬리", "Fixed": "픽스드", "fixed": "픽스드", "Fluoroprotein": "플루오로프로틴", "fluoroprotein": "플루오로프로틴", "Forming": "포밍", "forming": "포밍", "Integrated": "인티그레이티드", "Local": "로컬", "Markov": "마르코프", "Mobile": "모바일", "Multifunctional": "멀티펑셔널", "Nonautomatic": "논오토매틱", "Occupancy": "오큐펀시", "Others": "아더스", "Portable": "포터블", "Preburn": "프리번", "Protein": "프로틴", "Running": "러닝", "Temperature": "템퍼러처", "Zoned": "존드", "air": "에어", "application": "애플리케이션", "compartment": "컴파트먼트", "control": "컨트롤", "expansion": "익스팬션", "extinguishment": "익스팅귀시먼트", "media": "미디어", "mixing": "믹싱", "objectives": "오브젝티브스", "operated": "오퍼레이티드", "operation": "오퍼레이션", "proportioner": "프로포셔너", "purpose": "퍼포스", "resistant": "레지스턴트", "side": "사이드", "this": "디스", "Nozzle": "노즐", "Film": "필름", "Balanced": "밸런스드", "Proportioner": "프로포셔너", "Dam": "댐", "Dos": "도스", "Injection": "인젝션", "Layout": "레이아웃", "TANK": "탱크", "Drainage": "드레니지", "Aspirating": "애스퍼레이팅", "Blower": "블로어", "generator": "제너레이터", "Unbanded": "언밴디드", "rolled": "롤드", "kraft": "크래프트", "paper": "페이퍼", "Knock": "녹", "Down": "다운", "Dispersed": "디스퍼스드", "Condensed": "컨덴스드", "Engineered": "엔지니어드", "engineered": "엔지니어드", "Inert": "이너트", "gas": "가스", "Multipurpose": "멀티퍼퍼스", "chemical": "케미컬", "Throttling": "스로틀링", "process": "프로세스", "conversion": "컨버전", "efflux": "이플럭스", "surface": "서피스", "Abort": "어보트", "switch": "스위치", "out": "아웃", "valves": "밸브스", "Signs": "사인스", "delays": "딜레이스", "Sockolet": "소코렛", "Wintergreen": "윈터그린", "oil": "오일", "Global": "글로벌", "Warming": "워밍", "Potential": "포텐셜", "Ozone": "오존", "Depletion": "디플리션", "Novec": "노벡", "Triodide": "트라이오다이드", "Argon": "아르곤", "Argonite": "아르고나이트", "Nitrogen": "나이트로젠", "Inergen": "이너젠", "BLEND": "블렌드", "Blend": "블렌드", "Bank": "뱅크", "powder": "파우더", "Quantity": "퀀티티", "Correction": "코렉션", "correction": "코렉션", "Adjusted": "어저스티드", "Unclosable": "언클로저블", "openings": "오프닝스", "Acid": "애시드", "formation": "포메이션", "consideration": "컨시더레이션", "Fuel": "퓨얼", "geometry": "지오메트리", "Obstruction": "옵스트럭션", "within": "위딘", "Final": "파이널", "Halocarbon": "할로카본", "minimum": "미니멈", "Physiologically": "피지올로지컬리", "based": "베이스드", "pharmacokinetic": "파마코키네틱", "sensitization": "센시타이제이션", "Cardiac": "카디악", "curtain": "커튼", "building": "빌딩", "very": "베리", "Fume": "퓸", "Gel": "젤", "Enclosure": "인클로저", "puff": "퍼프", "Retention": "리텐션", "Holding": "홀딩", "Liquid": "리퀴드", "Isometric": "아이소메트릭", "Feed": "피드", "back": "백", "Regulator": "레귤레이터", "strip": "스트립", "indicator": "인디케이터", "floor": "플로어", "volume": "볼륨", "Damper": "댐퍼", "Pistion": "피스티온", "Low": "로우", "Venting": "벤팅", "Sub": "서브", "Centrifugal": "센트리퓨걸", "Impeller": "임펠러", "Multi": "멀티", "blade": "블레이드", "load": "로드", "Forward": "포워드", "Backward": "백워드", "curved": "커브드", "vane": "베인", "Axial": "액시얼", "Velocity": "벨로시티", "velocity": "벨로시티", "leaving": "리빙", "shown": "쇼운", "equal": "이퀄", "all": "올", "three": "쓰리", "types": "타입스", "relative": "렐러티브", "Closer": "클로저", "force": "포스", "differential": "디퍼렌셜", "Airflow": "에어플로우", "Initiation": "이니시에이션", "Operation": "오퍼레이션", "Draft": "드래프트", "Motor": "모터", "Tanaka": "타나카", "Opposed": "오포즈드", "Holing": "홀링", "logging": "로깅", "Second": "세컨드", "order": "오더", "Moody": "무디", "Colebrook": "콜브룩", "Von": "폰", "Karman": "카르만", "Friction": "프릭션", "Chart": "차트", "Round": "라운드", "SMACNA": "스마크나", "ASHRAE": "애시레이", "BOOK": "북", "CONTAM": "콘탐", "Seebeck": "제벡", "Peltier": "펠티에", "Thomson": "톰슨", "Photoelectric": "포토일렉트릭", "Piezoelectric": "피에조일렉트릭", "Spot": "스폿", "Thermistor": "서미스터", "Leak": "리크", "Invar": "인바", "Messenger": "메신저", "Mounting": "마운팅", "clip": "클립", "Support": "서포트", "Glue": "글루", "Mount": "마운트", "ceiling": "실링", "Sloping": "슬로핑", "Solid": "솔리드", "joist": "조이스트", "Girder": "거더", "space": "스페이스", "stratification": "스트래티피케이션", "Aspirator": "애스퍼레이터", "Cloud": "클라우드", "Xenon": "제논", "Alert": "얼럿", "Action": "액션", "room": "룸", "cap": "캡", "Share": "셰어", "Computer": "컴퓨터", "Video": "비디오", "Detection": "디텍션", "Sound": "사운드", "Spectrum": "스펙트럼", "Photo": "포토", "diode": "다이오드", "Noise": "노이즈", "Thermopile": "서모파일", "Painting": "페인팅", "booth": "부스", "shower": "샤워", "detector": "디텍터", "Skin": "스킨", "Proximity": "프락시미티", "Block": "블록", "Metal": "메탈", "Clad": "클래드", "Bus": "버스", "Shielded": "실디드", "Wire": "와이어", "Initiating": "이니시에이팅", "Device": "디바이스", "Circuits": "서킷츠", "Notification": "노티피케이션", "Appliance": "어플라이언스", "Signaling": "시그널링", "Bell": "벨", "Buzzer": "버저", "Monitor": "모니터", "Trouble": "트러블", "signal": "시그널", "Shared": "셰어드", "Designations": "데지그네이션스", "Prioritize": "프라이오리타이즈", "Segregate": "세그리게이트", "Dedicated": "데디케이티드", "Proprietary": "프로프라이어터리", "Record": "레코드", "Positive": "파지티브", "Alarm": "알람", "Sequence": "시퀀스", "Verification": "베리피케이션", "Features": "피처스", "Presignal": "프리시그널", "Feature": "피처", "Modulation": "모듈레이션", "Multiplexing": "멀티플렉싱", "Pulse": "펄스", "Amplitude": "앰플리튜드", "Division": "디비전", "Polling": "폴링", "Addressing": "어드레싱", "Scanning": "스캐닝", "Slave": "슬레이브", "Unwanted": "언원티드", "Audio": "오디오", "Horn": "혼", "Masker": "마스커", "Maskee": "마스키", "Loudness": "라우드니스", "Phon": "폰", "Private": "프라이빗", "Public": "퍼블릭", "Sleeping": "슬리핑", "area": "에어리어", "Speech": "스피치", "Intelligibility": "인텔리저빌리티", "Definition": "데피니션", "Transmission": "트랜스미션", "Excellent": "엑설런트", "Bad": "배드", "Reverberation": "리버버레이션", "Biomimetic": "바이오미메틱", "Electrochemical": "일렉트로케미컬", "Semiconductor": "세미컨덕터", "dispersive": "디스퍼시브", "infrared": "인프라레드", "absorption": "앱솝션", "Purkinje": "푸르키네", "Acceptor": "억셉터", "Donor": "도너", "Electron": "일렉트론", "Photon": "포톤", "World": "월드", "trade": "트레이드", "center": "센터", "Inter": "인터", "Distortion": "디스토션", "Leaky": "리키", "coaxial": "코액시얼", "cable": "케이블", "resistance": "레지스턴스", "supporting": "서포팅", "Slot": "슬롯", "Sheath": "시스", "Simplex": "심플렉스", "Duplex": "듀플렉스", "Impedance": "임피던스", "Matching": "매칭", "Loss": "로스", "node": "노드", "Charge": "차지", "carrier": "캐리어", "Work": "워크", "Apparent": "어패런트", "Reactive": "리액티브", "Voltage": "볼티지", "Protective": "프로텍티브", "Functional": "펑셔널", "oxygen": "옥시전", "OXYGEN": "옥시전", "XENON": "제논", "yellow": "옐로", "Hourglass": "아워글라스", "hourglass": "아워글라스", "methods": "메서즈", "Slip": "슬립", "Hysteresis": "히스테리시스", "Drive": "드라이브", "Variable": "베리어블", "Speed": "스피드", "Separator": "세퍼레이터", "Electrolyte": "일렉트롤라이트", "Smart": "스마트", "Instrumentation": "인스트루먼테이션", "Harmonics": "하모닉스", "Pallets": "팰리츠", "Confinement": "컨파인먼트", "Suspension": "서스펜션", "Shed": "셰드", "Silo": "사일로", "Dome": "돔", "Coal": "콜", "Silos": "사일로스", "Pulverizers": "펄버라이저스", "Issue": "이슈", "cigarettes": "시거레츠", "Monopole": "모노폴", "Rotor": "로터", "Blade": "블레이드", "Gearbox": "기어박스", "Yawing": "요잉", "Pitching": "피칭", "controller": "컨트롤러", "Monitoring": "모니터링", "Feathering": "페더링", "Transformer": "트랜스포머", "Aux": "옥스", "Switching": "스위칭", "Breaker": "브레이커", "blanking": "블랭킹", "plates": "플레이츠", "Peat": "피트", "layer": "레이어", "Urban": "어반", "Wildland": "와일드랜드", "Ground": "그라운드", "Stem": "스템", "Crown": "크라운", "Firebrands": "파이어브랜즈", "Candle": "캔들", "Dragon": "드래곤", "Eggs": "에그스", "Himawari": "히마와리", "Whirl": "월", "Firestorm": "파이어스톰", "Blue": "블루", "Orange": "오렌지", "Red": "레드", "Layering": "레이어링", "Polymethyl": "폴리메틸", "methacrylate": "메타크릴레이트", "Polycarbonate": "폴리카보네이트", "Rolling": "롤링", "Hypocenter": "하이포센터", "Offset": "오프셋", "Buckling": "버클링", "PosMAC": "포스맥", "Sway": "스웨이", "Bracing": "브레이싱", "Thought": "소트", "experiment": "익스페리먼트", "Scene": "신", "Reconstruction": "리컨스트럭션", "Isochar": "아이소차", "Inverted": "인버티드", "cone": "콘", "Pointer": "포인터", "Arrow": "애로", "Pour": "포어", "shaped": "셰이프트", "burn": "번", "Ghost": "고스트", "Seam": "심", "Doughnut": "도넛", "Vectoring": "벡터링", "Trailer": "트레일러", "Spalling": "스폴링", "blister": "블리스터", "Melting": "멜팅", "materials": "머티리얼스", "Mapping": "매핑", "Primary": "프라이머리", "Bead": "비드", "Secondary": "세컨더리", "Pore": "포어", "pattern": "패턴", "Char": "차", "Collapse": "컬랩스", "circle": "서클", "Agency": "에이전시", "Owner": "오너", "Guaranteed": "개런티드", "Price": "프라이스", "Qualification": "퀄리피케이션", "Front": "프런트", "loading": "로딩", "Prefabrication": "프리패브리케이션", "pallet": "팰릿", "Prying": "프라잉", "Radio": "라디오", "section": "섹션", "vessel": "베슬"}, "UNITS": {"kcal": "킬로칼로리", "cal": "칼로리", "kW": "킬로와트", "MW": "메가와트", "W": "와트", "kJ": "킬로줄", "mJ": "밀리줄", "J": "줄", "kg": "킬로그램", "g": "그램", "mm": "밀리미터", "cm": "센티미터", "km": "킬로미터", "m": "미터", "μm": "마이크로미터", "min": "미닛", "sec": "세크", "s": "세크", "h": "아워", "MPa": "메가파스칼", "kPa": "킬로파스칼", "Pa": "파스칼", "atm": "에이티엠", "L": "리터", "ℓ": "리터", "mol": "몰", "K": "켈빈", "℃": "도씨", "Ω": "옴", "A": "암페어", "kV": "킬로볼트", "V": "볼트", "lx": "럭스", "pF": "피코패럿", "F": "패럿", "C": "쿨롱", "lpm": "엘피엠", "ppm": "피피엠", "dB": "데시벨", "Vol%": "볼륨 퍼센트", "%": "퍼센트", "kgf": "킬로그램 포스", "mmHg": "밀리미터 에이치지", "mL": "밀리리터", "moles": "몰스", "mole": "몰", "kmol": "킬로몰", "MJ": "메가줄", "mg": "밀리그램", "Sm": "스탠다드 미터", "kN": "킬로뉴턴", "N": "뉴턴", "Wb": "웨버", "Hz": "헤르츠", "Farad": "패럿", "Volt": "볼트", "vol": "볼륨", "H": "헨리", "Cs": "씨에스", "℧": "모", "rpm": "알피엠", "l": "리터", "hr": "아워", "ms": "밀리세크", "rev": "레볼루션", "kHz": "킬로헤르츠", "mmAq": "밀리미터 아쿠아", "mAq": "미터 아쿠아", "bar": "바", "psi": "피에스아이", "hPa": "헥토파스칼", "cd": "칸델라", "rad": "라디안", "sr": "스테라디안", "tonf": "톤 포스", "ton": "톤", "kVar": "킬로바", "Var": "바", "μF": "마이크로패럿", "CMH": "씨엠에이치"}, "GRK": {"α": "알파", "β": "베타", "γ": "감마", "δ": "델타", "Δ": "델타", "∆": "델타", "ε": "입실론", "η": "에타", "θ": "세타", "λ": "람다", "μ": "뮤", "ν": "뉴", "π": "파이", "ρ": "로", "σ": "시그마", "Σ": "시그마", "∑": "시그마", "τ": "타우", "ϕ": "파이", "φ": "파이", "ω": "오메가", "∞": "무한대", "ℓ": "엘", "κ": "카파", "ξ": "크사이", "χ": "카이", "ψ": "프사이", "ζ": "제타", "Φ": "파이", "Ψ": "프사이", "Λ": "람다", "Θ": "세타"}, "PRON": {"조건": "조껀", "인화점": "인화쩜", "발화점": "발화쩜", "가연성": "가연썽", "흡열": "흐별", "열용량": "열룡냥", "작열": "장녈", "물적": "물쩍", "발열": "바렬", "백분율": "백뿐뉼", "열응력": "여릉녁", "천분율": "천분뉼", "발열량": "바렬량", "불연성": "부련썽", "평가": "평까", "안전성": "안전썽", "밀도": "밀또", "활동": "활똥", "물질": "물찔", "실시": "실씨", "발생": "발쌩", "위험성": "위험썽", "영향성": "영향썽", "필요성": "피료썽", "신뢰성": "실뢰썽", "유해성": "유해썽", "중요성": "중요썽", "안정성": "안정썽", "인화성": "인화썽", "가능성": "가능썽", "경제성": "경제썽", "난연성": "나년썽", "다양성": "다양썽", "전도성": "전도썽", "폭발성": "폭빨썽", "소멸성": "소멸썽", "재현성": "재현썽", "적응성": "저긍썽", "홍반성": "홍반썽", "수포성": "수포썽", "이중성": "이중썽", "내열성": "내열썽", "책임성": "채김썽", "적정성": "적쩡썽", "타당성": "타당썽", "전문성": "전문썽", "방염성": "방염썽", "불활성": "불활썽", "활성": "활썽", "단점": "단쩜", "장점": "장쩜", "문제점": "문제쩜", "차이점": "차이쩜", "전이점": "저니쩜", "한계점": "한계쩜", "만점": "만쩜", "평점": "평쩜", "배점": "배쩜", "가산점": "가산쩜", "중점": "중쩜", "점수": "점쑤", "비점": "비쩜", "결정": "결쩡", "절대": "절때", "실제": "실쩨", "일정": "일쩡", "발전": "발쩐", "질식": "질씩", "질소": "질쏘", "단열재": "다녈째", "밀집": "밀찝", "밀접": "밀쩝", "별도": "별또", "일지": "일찌", "출동": "출똥", "발신": "발씬", "절단": "절딴", "설정": "설쩡", "굴절": "굴쩔", "질주": "질쭈", "철저": "철쩌", "일주": "일쭈", "골재": "골째", "실증": "실쯩", "불시": "불씨", "철도": "철또", "발주": "발쭈", "실적": "실쩍", "달성": "달썽", "불성실": "불썽실", "인적": "인쩍", "요건": "요껀", "안건": "안껀", "허가권": "허가꿘", "고장율": "고장뉼"}, "PRON_LB": {"평가": "(?<!수)", "실제": "(?<![속거손])", "실시": "(?<!부)"}, "PRON_LA": {"조건": "(?![축물])", "중점": "(?![화검등멸착])", "단점": "(?![화검등멸착])", "장점": "(?![화검등멸착])", "비점": "(?![화검등멸착])", "배점": "(?![화검등멸착])", "만점": "(?![화검등멸착])", "평점": "(?![화검등멸착])", "가산점": "(?![화검등멸착])", "일지": "(?!라도)", "인화점": "(?![화검등멸착])", "발화점": "(?![화검등멸착])", "문제점": "(?![화검등멸착])", "차이점": "(?![화검등멸착])", "전이점": "(?![화검등멸착])", "한계점": "(?![화검등멸착])"}, "SUBW": {"conducted": "컨덕티드", "stored": "스토어드", "max": "맥스", "min": "민", "air": "에어", "fuel": "퓨얼", "total": "토탈", "out": "아웃", "in": "인", "actual": "액추얼", "stoich": "스토이크", "code": "코드", "Newton": "뉴턴", "Fourier": "푸리에", "low": "로우", "high": "하이"}};
  var LET = {}; 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach(function (c, i) { LET[c] = '에이 비 씨 디 이 에프 지 에이치 아이 제이 케이 엘 엠 엔 오 피 큐 알 에스 티 유 브이 더블유 엑스 와이 제트'.split(' ')[i]; });
  var GRK = SD.GRK; ['κ:카파', 'ξ:크사이', 'χ:카이', 'ψ:프사이', 'ζ:제타', 'Φ:파이', 'Ψ:프사이', 'Λ:람다', 'Θ:세타'].forEach(function (x) { var p = x.split(':'); GRK[p[0]] = p[1]; });
  var ONES = '제로 원 투 쓰리 포 파이브 식스 세븐 에잇 나인 텐 일레븐 트웰브 써틴 포틴 피프틴 식스틴 세븐틴 에이틴 나인틴'.split(' ');
  var TENS = { 2: '트웬티', 3: '써티', 4: '포티', 5: '피프티', 6: '식스티', 7: '세븐티', 8: '에이티', 9: '나인티' };
  function koNum(s) { var n = +s, d = '영일이삼사오육칠팔구', r = ''; [[1000, '천'], [100, '백'], [10, '십']].forEach(function (x) { var q = Math.floor(n / x[0]); n %= x[0]; if (q) r += (q === 1 ? '' : d[q]) + x[1]; }); return r + (n ? d[n] : '') || '영'; }
  function eng(n) { n = +n; if (n < 20) return ONES[n]; if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ONES[n % 10] : ''); return String(n).split('').map(function (c) { return ONES[+c]; }).join(' '); }
  var esc = function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  var byLen = function (o) { return Object.keys(o).sort(function (a, b) { return b.length - a.length; }); };
  var WORDS = SD.WORDS, UNITS = SD.UNITS, UPOW = { '²': '제곱', '³': '세제곱' };
  var WK = byLen(WORDS), WRE = WK.length ? new RegExp('(?<![A-Za-z])(' + WK.map(esc).join('|') + ')(?![A-Za-z])', 'g') : null;
  var UNIT_RE = byLen(UNITS).map(esc).join('|');
  var UEXPR = '(?:' + UNIT_RE + ')[²³]?(?:⁻¹)?(?:\\s?[/·]\\s?(?:' + UNIT_RE + ')[²³]?(?:⁻¹)?)*';
  function letters(w) { return w.split('').map(function (c) { return LET[c.toUpperCase()] || GRK[c] || c; }).join(''); }
  function v(t) {
    var out = (t.match(/[A-Za-z]+|[가-힣]+|\d+(?:\.\d+)?|./g) || []).map(function (tok) {
      if (/^[A-Za-z]+$/.test(tok)) return SD.SUBW[tok] && tok.length > 1 ? SD.SUBW[tok] : ({ log: '로그', ln: '엘엔', e: '이' }[tok] || letters(tok));
      return GRK[tok] || tok;
    });
    return out.length > 1 ? out.filter(function (x) { return x.trim(); }).join(' ') : out.join('');
  }
  function unitRead(u) {
    var out = [], P = u.split(/(\s?[/·]\s?)/);
    for (var i = 0; i < P.length; i++) {
      var p = P[i].trim();
      if (p === '/') { out.push('퍼'); continue; }
      if (p === '·' || !p) continue;
      if (/^(초|분|시간)$/.test(p)) { out.push(p); continue; }
      var mm = new RegExp('^(' + UNIT_RE + ')([²³]?)(⁻¹)?$').exec(p);
      if (!mm) return null;
      if (mm[3]) out.push('퍼');
      out.push((mm[2] ? UPOW[mm[2]] : '') + UNITS[mm[1]]);
    }
    return out.join(' ');
  }
  function isUnit(s) { s = s.trim(); return !!s && s.split(/\s*=\s*/).every(function (x) { return unitRead(x.trim()); }); }
  function words(t) { return WRE ? t.replace(WRE, function (m) { return ' ' + WORDS[m] + ' '; }) : t; }

  /* ── 한 줄 읽기(say.py norm_line + say_part 보강) ── */
  var ROMK = { 'Ⅰ': '일', 'Ⅱ': '이', 'Ⅲ': '삼', 'Ⅳ': '사', 'Ⅴ': '오', 'Ⅵ': '육', 'Ⅶ': '칠', 'Ⅷ': '팔', 'Ⅸ': '구', 'Ⅹ': '십', 'Ⅺ': '십일', 'Ⅻ': '십이' };
  // 세 권 읽기 통일(say_part.py _unify, 2026-11-29) 가운데 어느 교재에나 맞는 것
  function unify(t) {
    t = t.replace(/(?<![\dA-Za-z.])([2345])D(?![A-Za-z0-9])(?!\s*(?:≤|≥|<|>))/g, function (m, d) { return { 2: ' 투 디 ', 3: ' 쓰리 디 ', 4: ' 포 디 ', 5: ' 파이브 디 ' }[d]; });
    t = t.replace(/\s*&\s*/g, ' 앤드 ');
    t = t.replace(/(\d[\d.,]*)\s?±\s?(\d[\d.,]*)\s?(?:℉|°F|˚F)/g, '화씨 $1 ± $2도');
    t = t.replace(/(\d[\d.,]*)\s?(?:℉|°F|˚F)/g, '화씨 $1도');
    t = t.replace(/\[\s*°R\s*\]/g, ' ‖ 도 랭킨 ');
    return t;
  }
  function partNorm(t) {
    t = unify(t);
    t = t.replace(/≃|≅/g, ' ≒ ').replace(/⋯|…/g, ' 점점점 ').replace(/∫/g, ' 적분 ');
    t = t.replace(/(\S+)\s*≪\s*(\S+)/g, '$1, $2보다 훨씬 작음');
    t = t.replace(/["“”]/g, '');
    t = t.replace(/(?<=\d)\s?·\s?(?=\d)/g, ', ');
    t = t.replace(/(?<=[A-Z])\*/g, ' 스타 ');
    t = t.replace(/㎛/g, ' 마이크로미터 ').replace(/∂/g, ' 파셜 ').replace(/≈/g, ' 약 ').replace(/∵/g, ' 왜냐하면 ').replace(/↔/g, ', ').replace(/Ⓐ/g, ' 에이 ').replace(/Ⓑ/g, ' 비 ');
    t = t.replace(/(?<=[가-힣])\s*×(?=\s*(?:[,)]|$))/g, ' 없음').replace(/○/g, ' 있음 ');
    t = t.replace(/\*/g, ' 스타 ').replace(/比|「|」|『|』/g, '');
    t = t.replace(/\s*([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ])(?=([가-힣])?)/g, function (m, r, k) { return ' ' + ROMK[r] + '롬롬' + (k ? '' : ' '); });   // 2026-11-29 로마 숫자는 한자 수(일·이·삼…), 롬롬은 조사 붙임 막는 표지
    var UB = new RegExp('(?<![A-Za-z])(' + UEXPR + ')(?![A-Za-z²³])', 'g');
    t = t.split(/(\[[^\[\]]*\])/).map(function (x) {
      if (x[0] === '[') return x;
      x = x.replace(UB, function (m, u) { var r = unitRead(u); return ((u.indexOf('/') >= 0 && !/^[A-Z]\s?\/\s?[A-Z]$/.test(u)) || /^(kcal|mol|sec|atm|kPa|MPa|ppm|kmol|MJ)$/.test(u)) && r ? ' ' + r + ' ' : u; });
      return x.replace(/(?<![A-Za-z])(Farad|Volt|vol)(?![A-Za-z])/g, function (m) { return { Farad: ' 패럿 ', Volt: ' 볼트 ', vol: ' 볼륨 ' }[m]; }).replace(/Ω/g, ' 옴 ');
    }).join('');
    t = t.replace(/[㉠㉡㉢㉣㉤㉥]/g, function (c) { return '가나다라마바'['㉠㉡㉢㉣㉤㉥'.indexOf(c)] + ' '; });
    return t;
  }
  function norm(t) {
    t = partNorm(t);
    t = t.replace(/ /g, ' ').replace(/″/g, ' 투프라임 ');
    t = t.replace(/[₀-₉]/g, function (c) { return String(c.charCodeAt(0) - 0x2080); });
    t = t.replace(/ṁ/g, 'ṁ').replace(/q̇/g, 'q̇');
    t = t.replace(/([A-Za-z])̇/g, function (m, c) { return ' ' + letters(c) + ' 닷 '; });
    t = t.replace(/\(?\s*p\.\s?\d+(?:\s?[~,·-]\s?\d+)*\s*\)?/g, ' ');
    t = words(t);
    t = t.replace(/(?<=[A-Za-z0-9])-(?=[A-Za-z0-9])/g, ' ');
    [['½', '2 분의 1'], ['中', ' 중 '], ['※', ''], ['〈', ' '], ['〉', ' '], ['‘', ''], ['’', ''], ["'", '']].forEach(function (p) { t = t.split(p[0]).join(p[1]); });
    t = t.replace(/[①-⑳]/g, function (c) { return (c.charCodeAt(0) - 0x245F) + '번 '; });
    t = t.replace(/\[([^\[\]]*)\]/g, function (m, c) {
      if (isUnit(c)) return '‖ ' + c.trim().split(/\s*=\s*/).map(function (x) { return unitRead(x.trim()); }).join(', 는 ') + ' ';
      if (/^[가-힣 ]+$/.test(c)) return ' ' + c + ', ';
      return ' 괄호, ' + c + ', ';
    });
    t = t.replace(/(?<![A-Za-z\d.])(\d+(?:\.\d+)?)\((?![가-힣])/g, '$1 곱하기 (');
    t = t.replace(new RegExp('(?<![\\w.])(\\d[\\d,]*(?:\\.\\d+)?)\\s?(' + UEXPR + ')(?![A-Za-z²³])', 'g'), function (m, n, u) { return n + ' ' + (unitRead(u) || u) + ' '; });
    t = t.replace(/℃/g, ' 도씨 ').replace(/℉/g, ' 화씨 ').replace(/%/g, ' 퍼센트 ');
    t = words(t);
    t = t.replace(/(?<![\w.])(\d+)([A-Z])/g, '$1 $2');
    t = t.replace(/(?<![A-Za-z])[A-Za-z][A-Za-z0-9]*/g, function (w) {
      if (/^(?:[A-Z][a-z]?\d*)+$/.test(w) && !/^[A-Z][a-z]{2,}$/.test(w)) return ' ' + w.replace(/[A-Z][a-z]?|\d+/g, function (x) { return /\d/.test(x) ? eng(x) : letters(x); }) + ' ';
      return ' ' + letters(w) + ' ';
    });
    Object.keys(GRK).forEach(function (k) { t = t.split(k).join(' ' + GRK[k] + ' '); });
    var eq = t.indexOf('=') >= 0;
    t = t.replace(/≠\s*0/g, ', 는 0이 아님').replace(/≠/g, ', 는 같지 않음, ');
    t = t.replace(/(\S+)\s*≫\s*(\S+)/g, '$1, $2보다 훨씬 큼');
    t = t.replace(/=/g, ', 는. ');
    t = t.replace(/\+/g, eq ? ' 플러스 ' : ' 더하기 ').replace(/−/g, eq ? ' 마이너스 ' : ' 빼기 ');
    t = t.replace(/(?<=\s)-(?=\s)/g, ' 빼기 ');
    [['×', ' 곱하기 '], ['÷', ' 나누기 '], ['∝', ' 비례 '], ['≤', ' 이하 '], ['≥', ' 이상 '], ['≒', ' 약 '], ['±', ' 플러스마이너스 '], ['<', ' 미만 '], ['>', ' 초과 '],
     ['→', ', '], ['⇒', ', '], ['↑', ' 증가 '], ['↓', ' 감소 '], ['~', ' 에서 '], ['∼', ' 에서 '], ['—', ', '], ['–', ', '], [' / ', ', '], ['/', ' 퍼 '], [':', ', '], [';', ', '],
     ['°', ' 도 '], ['²', ' 의 2 승 '], ['³', ' 의 3 승 '], ['⁻¹', ' 의 마이너스 1 승 '], ['∞', ' 무한대 '], ['△', ' 세모 ']].forEach(function (p) { t = t.split(p[0]).join(p[1]); });
    t = t.replace(/(?<=[가-힣\w])·(?=[\s,.)]|$)/g, ' 라디칼').replace(/·/g, ' ').replace(/-/g, ' ');
    t = t.replace(/^\s*[-•]\s*/, '');
    var pairs = { 은: '는', 는: '은', 이: '가', 가: '이', 을: '를', 를: '을', 과: '와', 와: '과', 으로: '로', 로: '으로' };
    for (var k = 0; k < 3; k++) t = t.replace(/(\S*)\(([^()]*)\)(으로|은|는|이|가|을|를|의|와|과|도|로|에서|에)?(?=[\s,.?]|$)/g, function (m, w, c, j) {
      c = c.trim(); j = j || '';
      if (!c) return w + j;
      if (j) {
        var last = c.match(/[가-힣]/g), bat = last && (last[last.length - 1].charCodeAt(0) - 0xAC00) % 28 !== 0;
        if (pairs[j] && last) j = (/^(은|이|을|과|으로)$/.test(j) === !!bat) ? j : pairs[j];
        return w + ' ' + c + j + ',';
      }
      return w + ', ' + c + ',';
    });
    t = t.replace(/[()]/g, ', ').replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1');
    t = t.replace(/,(\s*,)+/g, ',').replace(/,\s*\./g, '.').replace(/\.\s*,/g, '.').replace(/(는\.)\s*는\./g, '$1');
    return t.replace(/^[\s,]+|[\s,]+$/g, '');
  }

  /* ── HTML 풀기(say.py render) ── */
  var BLOCK = /^(DIV|P|LI|UL|OL|TR|H[1-6]|DT|DD|BLOCKQUOTE|SECTION|ARTICLE|HEADER|FOOTER|FIGCAPTION|DL|PRE)$/;
  function cls(n) { return ' ' + (n.getAttribute && n.getAttribute('class') || '') + ' '; }
  function has(n, re) { return re.test(cls(n)); }
  function kidsEl(n) { return [].filter.call(n.childNodes, function (k) { return k.nodeType === 1; }); }
  function prevText(n) { var p = n.previousSibling; return p && p.nodeType === 3 ? p.nodeValue : ''; }
  function render(n, math) {
    if (n.nodeType === 3) {
      var t = n.nodeValue.replace(/''/g, '″');
      if (math && t.indexOf('[') < 0 && t.indexOf(']') < 0) {
        if (t.trim() === '·') return ' 곱하기 ';
        t = t.replace(/(?:(?<=\S)|^)·(?=\s|$|[),])/g, ' 라디칼').replace(/·/g, ' 곱하기 ').replace(/\blog\b/g, ' 로그 ').replace(/\bln\b/g, ' 엘엔 ');
      }
      return t;
    }
    if (n.nodeType !== 1) return '';
    var tg = n.tagName;
    if (/^(IMG|SVG|PATH|SCRIPT|STYLE|FIGURE|CANVAS|BUTTON|INPUT|VIDEO|AUDIO)$/.test(tg) || has(n, / (src|fc|nt|rw|imm|fig|figs|figure|noread|bkx-img) /)) return '';
    var m2 = math || has(n, / (m|eq|math|katex|mjx) /);
    var inner = function () { var s = ''; n.childNodes.forEach(function (k) { s += render(k, m2); }); return s; };
    if (tg === 'BR') return '\n';
    // 분수: class 에 fr·frac 가 든 요소. 분자·분모는 이름(nu·num·n·top / de·den·d·bot)이나 차례로
    if (has(n, / (fr|frac|fraction|mfrac) /)) {
      var K = kidsEl(n).filter(function (k) { return !has(k, / (bar|line|fl) /) && k.tagName !== 'HR'; });
      var nu = K.filter(function (k) { return has(k, / (nu|num|n|top|numer|numerator) /); })[0] || K[0];
      var de = K.filter(function (k) { return has(k, / (de|den|d|bot|denom|denominator) /); })[0] || K[1];
      if (nu && de) return ' ' + render(de, true).trim() + ' 분의 ' + render(nu, true).trim() + ' ';
    }
    if (has(n, / (sr|sqrt|root|rad|radical) /)) return ' 루트 ' + inner().trim() + ' ';
    if (has(n, / (dt|dot) /) && tg === 'SPAN') return ' ' + inner().trim() + ' 닷';
    if (has(n, / bp /)) return inner().trim() === '(' ? ' ( ' : ' ) ';
    if (tg === 'I' || tg === 'VAR' || tg === 'EM' && m2) {
      var raw = ''; n.childNodes.forEach(function (k) { raw += k.nodeType === 3 ? k.nodeValue : render(k, true); });
      if (/\d\s*$/.test(prevText(n)) && UNITS[raw] && (raw.length > 1 || raw === 'L' || raw === 'K')) return ' ' + UNITS[raw] + ' ';
      if (/^[A-Z][a-z]?$/.test(raw) && n.nextSibling && n.nextSibling.nodeType === 1 && n.nextSibling.tagName === 'SUB' && /^\d+$/.test(n.nextSibling.textContent.trim()) && /^(O|N|H|C|S|F)$/.test(raw)) return ' ' + raw;
      return ' ' + v(raw) + ' ';
    }
    if (tg === 'SUB') {
      var s = inner().trim();
      if (/^\d+$/.test(s)) {
        var pv = prevText(n), ps = n.previousSibling;
        if (/[A-Z][a-z]?$/.test(pv) && !(ps && ps.nodeType === 1)) return s;
        if (s.length >= 2 && !/L[CD]\s*$/.test(pv)) return ' ' + koNum(s) + ' ';
        return ' ' + eng(s) + ' ';
      }
      return ' ' + (SD.SUBW[s] || s.replace(/\d+/g, function (x) { return eng(x); })) + ' ';
    }
    if (tg === 'SUP') {
      var u = inner().trim();
      if (u === '*') return ' 라디칼 ';
      if (u === '−' || u === '-') return ' 마이너스 ';
      if (u === '+') return ' 플러스 ';
      if (u === 'TM') return '';
      if (u === '2') return ' 의 2 승 ';
      return ' 의 ' + u.replace(/[−-]/g, '마이너스 ') + ' 승 ';
    }
    if (BLOCK.test(tg)) { var b = inner().trim(); return b ? '\n' + b + '\n' : ''; }
    if (tg === 'B' || tg === 'STRONG') { var bb = inner(); if (has(n, / (h|sub|lab|tt|ttl|title) /)) return '\n' + bb + '\n';
      var pv = n.previousSibling; while (pv && pv.nodeType === 3 && !pv.nodeValue.trim()) pv = pv.previousSibling;
      var nx = n.nextSibling; if (!pv && n.parentNode && /^(LI|DT|P|DIV)$/.test(n.parentNode.tagName) && nx && nx.nodeType === 3 && /^[^\s.,:;)]/.test(nx.nodeValue) && !/[.,:;?]\s*$/.test(bb)) return bb + '. ';
      return bb; }
    return inner();
  }

  /* ── 표: 칸마다 「열 이름. 줄 이름. 값 ‖」(say_part 2026-11-20 규칙), 그 밖은 칸을 차례로 ── */
  function grid(tb) {
    var rows = [].slice.call(tb.querySelectorAll('tr')), g = [], pend = {};
    rows.forEach(function (r, ri) {
      var row = {}, col = 0;
      [].forEach.call(r.children, function (c) {
        if (!/^T[HD]$/.test(c.tagName)) return;
        while (pend[ri + ',' + col]) { row[col] = pend[ri + ',' + col]; col++; }
        var o = { tg: c.tagName, el: c, rs: +c.getAttribute('rowspan') || 1, cs: +c.getAttribute('colspan') || 1, r0: ri };
        for (var dc = 0; dc < o.cs; dc++) { row[col + dc] = o; for (var dr = 1; dr < o.rs; dr++) pend[(ri + dr) + ',' + (col + dc)] = o; }
        col += o.cs;
      });
      while (pend[ri + ',' + col]) { row[col] = pend[ri + ',' + col]; col++; }
      g.push(row);
    });
    return g;
  }
  function cellT(c) { return render(c, false).replace(/\n+/g, ', ').replace(/\s+/g, ' ').trim().replace(/[.,]\s*$/, ''); }
  function lab(c) { var y = cellT(c).replace(/\s*\[[^\[\]]*\]/g, ''), z = y.replace(/\s*[(（][^()（）]*[)）]/g, ''); return (z.trim() ? z : y).trim(); }
  function val(c) { var t = c.textContent.replace(/\s/g, ''); if (/^(×|X|✕)$/.test(t)) return '없음'; if (/^(○|O|◯)$/.test(t)) return '있음'; if (/^[-−–]$/.test(t)) return '없음'; return cellT(c); }
  function table(tb) {
    var g = grid(tb), nc = 0; g.forEach(function (r) { nc = Math.max(nc, Object.keys(r).length); });
    var nh = 0; while (nh < g.length && Object.keys(g[nh]).length && Object.keys(g[nh]).every(function (k) { return g[nh][k].tg === 'TH'; })) nh++;
    var data = g.slice(nh), mode = '', out = [];
    if (nh && data.length && data.every(function (r) { return Object.keys(r).length === nc; })) {
      if (nc >= 3 && data.every(function (r) { return r[0].tg === 'TH'; })) mode = 'A';
      else if (nc >= 2 && data.every(function (r) { return r[0].tg === 'TD'; })) mode = 'B';
    }
    if (mode) {
      var hdr = g[nh - 1], corner = g[0][0];
      data.forEach(function (r, i) {
        var ar = nh + i, rl = mode === 'A' ? lab(r[0].el) : '', seen = [], parts = [];
        for (var j = mode === 'A' ? 1 : 0; j < nc; j++) {
          var c = r[j]; if (!c || seen.indexOf(c) >= 0 || c.r0 !== ar || !c.el.textContent.trim()) continue; seen.push(c);
          var cl = hdr[j] && !(mode === 'A' && hdr[j] === corner) ? lab(hdr[j].el) : '';
          var all = c.cs >= (mode === 'A' ? nc - 1 : nc);
          parts.push((all ? [rl] : [cl, rl]).filter(function (x) { return x; }).concat([val(c.el)]).join('. '));
        }
        if (!parts.length && rl && r[0].r0 === ar) parts = [rl];
        if (parts.length) out.push(parts.join(' ‖ ') + ' ‖');
      });
      return out.join('\n');
    }
    g.forEach(function (r) {
      var seen = [], line = '', cs = [];
      Object.keys(r).forEach(function (k) { var c = r[k]; if (seen.indexOf(c) < 0 && c.el.textContent.trim()) { seen.push(c); cs.push(c); } });
      cs.forEach(function (c, i) { line += val(c.el) + (i < cs.length - 1 ? (c.tg === 'TH' ? '. ' : ' ‖ ') : ''); });
      if (line) out.push(line + ' ‖');
    });
    return out.join('\n');
  }

  /* ── 뒤처리(say_part: pz · sq · post · 발음 사전 · 조사 붙임) ── */
  var PK = byLen(SD.PRON).map(function (a) { return [new RegExp((SD.PRON_LB[a] || '') + esc(a) + (/성$/.test(a) ? '(?!능)' : '') + (SD.PRON_LA[a] || (/점$/.test(a) ? '(?![화검등멸착])' : '')), 'g'), SD.PRON[a]]; });
  function post(t) {
    t = t.replace(/\s?의 2 승(?![\d])/g, ' 제곱');
    t = t.replace(/(?<=\d) (센티|밀리)?미터 제곱/g, function (m, a) { return ' 제곱' + (a || '') + '미터'; });
    t = t.replace(/(?<=\d) (센티|밀리)?미터 의 3 승/g, function (m, a) { return ' 세제곱' + (a || '') + '미터'; });
    t = t.replace(/(\d|만|면적|수|합) ?엠 제곱/g, '$1 제곱미터');
    t = t.replace(/(\d분) 더하기 /g, '$1 플러스 ');
    t = t.replace(/(도씨|미터|퍼센트|와트|킬로와트|켈빈|파스칼|그램|킬로줄|럭스|볼트|암페어|옴) (를|을|가|만|까지|의|에서|로|와|일|는|은|이|에)(?= [^\d]|[?.,]|$)/g, '$1$2');
    t = t.replace(/([가-힣]) 및\s+/g, '$1및 ').replace(/(\d) 개(?=[가-힣\s,.])/g, '$1개');
    PK.forEach(function (p) { t = t.replace(p[0], p[1]); });
    t = t.replace(/(^|[.?]\s*)‖\s*/g, '$1').replace(/‖(\s*‖)+/g, '‖').replace(/,\s*‖/g, ' ‖').replace(/(\s*‖)+\s*$/, '');
    return t.replace(/\s+/g, ' ').trim();
  }
  function lines(h) {
    var doc = new DOMParser().parseFromString('<body>' + String(h || '') + '</body>', 'text/html'), B = doc.body;
    // 대괄호 단위 안의 위첨자 → 유니코드(단위로 읽히게)
    [].slice.call(B.querySelectorAll('table')).forEach(function (tb) { var d = doc.createElement('div'); d.setAttribute('data-say', table(tb)); tb.parentNode.replaceChild(d, tb); });
    var raw = (function walk(n) {
      if (n.nodeType === 1 && n.hasAttribute('data-say')) return '\n' + n.getAttribute('data-say') + '\n';
      if (n.nodeType === 1 && n !== B && !n.querySelector('[data-say]')) return render(n, false);
      if (n.nodeType === 3) return render(n, false);
      var s = ''; n.childNodes.forEach(function (k) { s += walk(k); });
      return n !== B && n.nodeType === 1 && BLOCK.test(n.tagName) ? '\n' + s + '\n' : s;
    })(B);
    raw = raw.replace(/\[([^\[\]]*)\]/g, function (m) { return m.replace(/ 의 2 승 /g, '²').replace(/ 의 3 승 /g, '³').replace(/ 의 마이너스 1 승 /g, '⁻¹'); });
    var out = [];
    raw.split('\n').forEach(function (ln) {
      ln = ln.replace(/^\s*[-•·▪◦]\s+/, '').replace(/^\s*<([^<>]+)>\s*$/, '$1');
      if (!ln.trim()) return;
      var keep = / ‖$/.test(ln), s = norm(ln.replace(/ ‖$/, ''));
      s = s.replace(/‖\s*,/g, '‖').replace(/[ ,]+‖/g, ' ‖');
      if (!s) return;
      if (keep) out.push(s.replace(/[.,]$/, '') + ' ‖'); else out.push(/[.?]$/.test(s) ? s : s + '.');
    });
    return out.join(' ');
  }
  function q(h) { var t = post(lines(h)).replace(/롬롬/g, '').replace(/,\s*\?/g, '?').replace(/[ .,]+$/, ''); if (t.split('?').length > 2) t = t.replace(/\?,\s+/g, '? ').replace(/\?$/, '.'); return /[?.]$/.test(t) ? t : t + '?'; }
  function a(h) { return post(lines(h)).replace(/롬롬/g, '') || '그림은 화면에서 확인.'; }
  window.BKsay = { q: q, a: a, norm: norm, unitRead: unitRead };
})();
