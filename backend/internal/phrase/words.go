package phrase

// What the search understands, as people say it in Portuguese: without accents
// and in lower case. The first words of each entry are the ones shown and
// suggested; the others say the same thing.

// role tells the words that ask for something from the ones that only join them.
type role int

const (
	asks   role = iota
	filler      // "quero ver", "de", "dublado": says nothing about what to look for
	who         // "com", "do ator": the name of a person comes next
	like        // "parecidos com": the name of a title comes next
)

// piece is what some words of a phrase mean.
type piece struct {
	role role
	wish Wish
}

// genre is one of the genres the phrase can ask for. Key is how the tmdb package knows it.
type genre struct {
	key, name string // name: as it goes after "de"
	words     []string
	they, she string // the adjective in the plural, for the ones people say that way ("filmes infantis")
	noun      string // what these titles are called ("novelas"): it stands for "filmes" and "séries"
	fem       bool   // the noun is feminine
	only      bool   // the noun says it all: nobody asks for "filmes de novela"
}

var genres = []genre{
	{key: "action", name: "ação", words: []string{"acao", "action", "luta", "lutas", "tiroteio", "tiro"}},
	{key: "comedy", name: "comédia", words: []string{"comedia", "comedias", "comedy", "humor", "engracado", "engracados", "engracada", "engracadas", "besteirol", "para rir", "pra rir"}, noun: "Comédias", fem: true},
	{key: "horror", name: "terror", words: []string{"terror", "horror", "medo", "assustador", "assustadores", "assustadora", "assustadoras"}},
	{key: "drama", name: "drama", words: []string{"drama", "dramas", "triste", "tristes", "para chorar", "pra chorar"}},
	{key: "thriller", name: "suspense", words: []string{"suspense", "suspenses", "thriller", "thrillers"}},
	{key: "mystery", name: "mistério", words: []string{"misterio", "misterios", "investigacao", "detetive", "detetives"}},
	{key: "scifi", name: "ficção científica", words: []string{"ficcao cientifica", "ficcao", "sci fi", "scifi", "futurista", "futuristas"}},
	{key: "romance", name: "romance", words: []string{"romance", "romances", "romantico", "romanticos", "romantica", "romanticas", "amor"}},
	{key: "adventure", name: "aventura", words: []string{"aventura", "aventuras"}},
	{key: "animation", name: "animação", words: []string{"animacao", "animacoes", "desenho", "desenhos", "desenho animado", "desenhos animados"}, noun: "Animações", fem: true},
	{key: "fantasy", name: "fantasia", words: []string{"fantasia", "fantasias"}},
	{key: "crime", name: "crime", words: []string{"crime", "crimes", "policial", "policiais"}},
	{key: "documentary", name: "documentário", words: []string{"documentario", "documentarios", "doc", "docs"}, noun: "Documentários", only: true},
	{key: "family", name: "família", words: []string{"familia", "para a familia", "para familia", "pra familia", "em familia"}},
	{key: "kids", name: "criança", words: []string{"crianca", "criancas", "para criancas", "para crianca", "pra crianca", "pra criancas", "infantil", "infantis"}, they: "infantis", she: "infantis"},
	{key: "war", name: "guerra", words: []string{"guerra", "guerras"}},
	{key: "history", name: "história", words: []string{"historia", "historico", "historicos", "historica", "historicas", "epoca"}, they: "históricos", she: "históricas"},
	{key: "music", name: "música", words: []string{"musica", "musical", "musicais"}, they: "musicais", she: "musicais"},
	{key: "western", name: "faroeste", words: []string{"faroeste", "faroestes", "velho oeste", "bangue bangue", "western"}},
	{key: "reality", name: "reality show", words: []string{"reality show", "reality shows", "reality", "realities"}, noun: "Reality shows", only: true},
	{key: "soap", name: "novela", words: []string{"novela", "novelas"}, noun: "Novelas", fem: true, only: true},
}

// country is where a title was made; they and she are the adjective in the plural ("filmes coreanos", "séries coreanas").
type country struct {
	code, they, she string
	words           []string
}

var countries = []country{
	{"BR", "brasileiros", "brasileiras", []string{"brasileiro", "brasileira", "nacional", "nacionais", "do brasil"}},
	{"KR", "coreanos", "coreanas", []string{"coreano", "coreana", "da coreia", "sul coreano", "sul coreanos", "sul coreana", "sul coreanas"}},
	{"JP", "japoneses", "japonesas", []string{"japones", "japonesa", "do japao"}},
	{"US", "americanos", "americanas", []string{"americano", "americana"}},
	{"GB", "britânicos", "britânicas", []string{"britanico", "britanica", "ingleses", "inglesas"}},
	{"FR", "franceses", "francesas", []string{"frances", "francesa"}},
	{"ES", "espanhóis", "espanholas", []string{"espanhol", "espanhola"}},
	{"IT", "italianos", "italianas", []string{"italiano", "italiana"}},
	{"DE", "alemães", "alemãs", []string{"alemao", "alema"}},
	{"AR", "argentinos", "argentinas", []string{"argentino", "argentina"}},
	{"MX", "mexicanos", "mexicanas", []string{"mexicano", "mexicana"}},
	{"TR", "turcos", "turcas", []string{"turco", "turca"}},
	{"IN", "indianos", "indianas", []string{"indiano", "indiana", "bollywood"}},
	{"CN", "chineses", "chinesas", []string{"chines", "chinesa"}},
	{"PT", "portugueses", "portuguesas", nil},
	{"RU", "russos", "russas", []string{"russo", "russa"}},
	{"SE", "suecos", "suecas", []string{"sueco", "sueca"}},
	{"DK", "dinamarqueses", "dinamarquesas", []string{"dinamarques", "dinamarquesa"}},
	{"AU", "australianos", "australianas", []string{"australiano", "australiana"}},
	{"CO", "colombianos", "colombianas", []string{"colombiano", "colombiana"}},
}

// theme is what a title is about. Its keywords are the ones TMDB uses, in English.
type theme struct {
	key, name string // name: with the word that goes before it
	keywords  []string
	words     []string
}

var themes = []theme{
	{"christmas", "de Natal", []string{"christmas"}, []string{"natal", "natalino", "natalinos", "natalina", "natalinas", "papai noel"}},
	{"zombie", "de zumbi", []string{"zombie", "zombie apocalypse"}, []string{"zumbi", "zumbis", "apocalipse zumbi"}},
	{"vampire", "de vampiro", []string{"vampire"}, []string{"vampiro", "vampiros", "vampira", "vampiras"}},
	{"werewolf", "de lobisomem", []string{"werewolf"}, []string{"lobisomem", "lobisomens"}},
	{"witch", "de bruxa", []string{"witch", "witchcraft"}, []string{"bruxa", "bruxas", "bruxo", "bruxos", "bruxaria"}},
	{"superhero", "de super-herói", []string{"superhero", "superhero team"}, []string{"super heroi", "super herois", "super heroina", "super heroinas", "heroi", "herois"}},
	{"timetravel", "de viagem no tempo", []string{"time travel", "time loop"}, []string{"viagem no tempo", "viagens no tempo"}},
	{"space", "no espaço", []string{"outer space", "space travel", "astronaut", "spacecraft"}, []string{"espaco", "espacial", "espaciais", "astronauta", "astronautas", "nave espacial"}},
	{"alien", "de alienígena", []string{"alien", "alien invasion"}, []string{"alienigena", "alienigenas", "extraterrestre", "extraterrestres", "alien", "aliens", "invasao alienigena"}},
	{"dinosaur", "de dinossauro", []string{"dinosaur"}, []string{"dinossauro", "dinossauros"}},
	{"shark", "de tubarão", []string{"shark", "shark attack"}, []string{"tubarao", "tubaroes"}},
	{"robot", "de robô", []string{"robot", "artificial intelligence (a.i.)", "android"}, []string{"robo", "robos", "inteligencia artificial"}},
	{"heist", "de assalto", []string{"heist", "bank robbery", "bank robber"}, []string{"assalto", "assaltos", "roubo", "roubos", "assalto a banco"}},
	{"serialkiller", "de serial killer", []string{"serial killer"}, []string{"serial killer", "serial killers", "assassino em serie", "assassinos em serie"}},
	{"prison", "de prisão", []string{"prison", "prison escape"}, []string{"prisao", "cadeia", "presidio", "fuga da prisao"}},
	{"mafia", "de máfia", []string{"mafia", "gangster", "organized crime"}, []string{"mafia", "mafioso", "mafiosos", "gangster", "gangsters", "gangues"}},
	{"spy", "de espião", []string{"spy", "espionage", "secret agent"}, []string{"espiao", "espioes", "espionagem", "agente secreto", "agentes secretos"}},
	{"martialarts", "de artes marciais", []string{"martial arts", "kung fu", "karate"}, []string{"artes marciais", "kung fu", "karate", "carate"}},
	{"samurai", "de samurai", []string{"samurai"}, []string{"samurai", "samurais"}},
	{"ninja", "de ninja", []string{"ninja"}, []string{"ninja", "ninjas"}},
	{"pirate", "de pirata", []string{"pirate"}, []string{"pirata", "piratas"}},
	{"dragon", "de dragão", []string{"dragon"}, []string{"dragao", "dragoes"}},
	{"ghost", "de fantasma", []string{"ghost", "haunted house", "haunting"}, []string{"fantasma", "fantasmas", "casa assombrada", "casas assombradas", "assombracao"}},
	{"exorcism", "de possessão", []string{"exorcism", "demonic possession", "demon"}, []string{"possessao", "exorcismo", "exorcista", "demonio", "demonios"}},
	{"apocalypse", "de fim do mundo", []string{"post-apocalyptic future", "end of the world", "apocalypse"}, []string{"fim do mundo", "apocalipse", "pos apocaliptico", "pos apocalipticos", "apocaliptico", "apocalipticos"}},
	{"disaster", "de catástrofe", []string{"natural disaster", "disaster", "disaster film", "earthquake", "tsunami", "volcano"}, []string{"catastrofe", "catastrofes", "desastre", "desastres", "terremoto", "tsunami", "vulcao"}},
	{"airplane", "de avião", []string{"airplane", "airplane crash", "pilot"}, []string{"aviao", "avioes", "piloto", "pilotos"}},
	{"cars", "de corrida", []string{"car race", "street race", "race car driver", "auto racing"}, []string{"corrida", "corridas", "carro", "carros", "corrida de carro", "corrida de carros"}},
	{"football", "de futebol", []string{"football (soccer)", "soccer"}, []string{"futebol"}},
	{"boxing", "de boxe", []string{"boxing", "boxer"}, []string{"boxe", "boxeador", "luta livre"}},
	{"sports", "de esporte", []string{"sports", "sport", "sports team"}, []string{"esporte", "esportes", "esportivo", "esportivos"}},
	{"dance", "de dança", []string{"dance", "dancing"}, []string{"danca", "dancas", "dancarina", "dancarino"}},
	{"highschool", "de escola", []string{"high school", "coming of age", "teenager"}, []string{"escola", "colegial", "ensino medio", "adolescente", "adolescentes", "teen"}},
	{"wedding", "de casamento", []string{"wedding"}, []string{"casamento", "casamentos", "noiva", "noivas"}},
	{"truestory", "baseados em fatos reais", []string{"based on true story", "biography"}, []string{"baseados em fatos reais", "baseado em fatos reais", "baseadas em fatos reais", "baseada em fatos reais", "fatos reais", "historia real", "historias reais", "biografia", "biografias"}},
	{"book", "baseados em livro", []string{"based on novel or book"}, []string{"baseados em livro", "baseado em livro", "baseadas em livro", "baseados em livros", "livro", "livros"}},
	{"dog", "de cachorro", []string{"dog", "human animal relationship"}, []string{"cachorro", "cachorros", "cao", "caes"}},
	{"cat", "de gato", []string{"cat"}, []string{"gato", "gatos"}},
	{"snake", "de cobra", []string{"snake", "anaconda", "giant snake"}, []string{"cobra", "cobras", "sucuri"}},
	{"monster", "de monstro", []string{"monster", "giant monster", "kaiju"}, []string{"monstro", "monstros", "monstro gigante", "monstros gigantes"}},
	{"viking", "de viking", []string{"viking"}, []string{"viking", "vikings"}},
	{"medieval", "medievais", []string{"middle ages (476-1453)", "medieval", "knight"}, []string{"medieval", "medievais", "idade media", "cavaleiro", "cavaleiros"}},
	{"rome", "de Roma antiga", []string{"ancient rome", "gladiator", "roman empire"}, []string{"roma antiga", "gladiador", "gladiadores"}},
	{"mythology", "de mitologia", []string{"greek mythology", "norse mythology", "mythology"}, []string{"mitologia", "mitologia grega", "deuses"}},
	{"worldwar", "da Segunda Guerra", []string{"world war ii", "nazi", "holocaust (shoah)"}, []string{"segunda guerra", "segunda guerra mundial", "nazista", "nazistas", "nazismo", "holocausto"}},
	{"survival", "de sobrevivência", []string{"survival", "stranded"}, []string{"sobrevivencia", "ilha deserta"}},
	{"hospital", "de hospital", []string{"hospital", "doctor", "medical drama"}, []string{"medico", "medicos", "medica", "medicas", "hospital"}},
	{"court", "de tribunal", []string{"courtroom", "lawyer", "trial"}, []string{"tribunal", "advogado", "advogados", "julgamento"}},
	{"food", "de comida", []string{"cooking", "chef", "restaurant", "food"}, []string{"comida", "culinaria", "cozinha", "chef", "gastronomia"}},
	{"princess", "de princesa", []string{"princess", "fairy tale"}, []string{"princesa", "princesas", "conto de fadas", "contos de fadas"}},
	{"halloween", "de Halloween", []string{"halloween"}, []string{"halloween", "dia das bruxas"}},
	{"doll", "de boneco assassino", []string{"killer doll", "evil doll"}, []string{"boneco assassino", "boneca assassina", "boneca", "bonecas"}},
	{"clown", "de palhaço", []string{"clown", "evil clown", "killer clown"}, []string{"palhaco", "palhacos", "palhaco assassino"}},
	{"videogame", "baseados em jogos", []string{"based on video game", "video game"}, []string{"baseados em jogos", "baseado em jogo", "baseadas em jogos", "videogame", "video game", "jogos", "games"}},
	{"comics", "de quadrinhos", []string{"based on comic"}, []string{"quadrinhos", "hq", "hqs", "gibi"}},
	{"hacker", "de hacker", []string{"hacker", "computer hacker", "hacking"}, []string{"hacker", "hackers"}},
	{"multiverse", "de multiverso", []string{"multiverse", "parallel universe", "alternate universe"}, []string{"multiverso", "universo paralelo", "universos paralelos"}},
	{"revenge", "de vingança", []string{"revenge"}, []string{"vinganca", "vingancas"}},
	{"kidnapping", "de sequestro", []string{"kidnapping"}, []string{"sequestro", "sequestros"}},
	{"hitman", "de assassino de aluguel", []string{"hitman", "assassin"}, []string{"assassino de aluguel", "assassinos de aluguel", "matador", "matadores"}},
	{"lgbt", "LGBT", []string{"lgbt", "gay theme", "lesbian relationship"}, []string{"lgbt", "lgbtq", "lgbtqia", "gay", "gays", "lesbico", "lesbicos"}},
	{"religion", "de fé", []string{"christianity", "bible", "faith", "jesus christ"}, []string{"fe", "religioso", "religiosos", "religiosa", "religiosas", "biblico", "biblicos", "evangelico", "evangelicos", "jesus"}},
}

// studio is who made a title. Its companies are looked up by these names.
type studio struct {
	key, name string // name: with the word that goes before it
	companies []string
	words     []string
}

var studios = []studio{
	{"marvel", "da Marvel", []string{"Marvel Studios"}, []string{"marvel", "marvel studios"}},
	{"dc", "da DC", []string{"DC Films", "DC Studios", "DC Entertainment", "DC"}, []string{"dc", "dc comics"}},
	{"disney", "da Disney", []string{"Walt Disney Pictures", "Walt Disney Animation Studios"}, []string{"disney"}},
	{"pixar", "da Pixar", []string{"Pixar"}, []string{"pixar"}},
	{"dreamworks", "da DreamWorks", []string{"DreamWorks Animation"}, []string{"dreamworks", "dream works"}},
	{"illumination", "da Illumination", []string{"Illumination"}, []string{"illumination"}},
	{"ghibli", "do Studio Ghibli", []string{"Studio Ghibli"}, []string{"studio ghibli", "ghibli"}},
	{"a24", "da A24", []string{"A24"}, []string{"a24"}},
}

// service is a streaming service, by its TMDB number.
type service struct {
	id    int
	name  string // with the word that goes before it
	words []string
}

var services = []service{
	{8, "na Netflix", []string{"netflix"}},
	{119, "no Prime Video", []string{"prime video", "amazon prime", "amazon", "prime"}},
	{337, "no Disney+", []string{"disney plus"}},
	{1899, "na HBO Max", []string{"hbo max", "hbo", "max"}},
	{350, "na Apple TV+", []string{"apple tv plus", "apple tv", "apple"}},
	{307, "no Globoplay", []string{"globoplay", "globo play", "globo"}},
	{531, "no Paramount+", []string{"paramount plus", "paramount"}},
	{283, "na Crunchyroll", []string{"crunchyroll"}},
}

// said are the words with a meaning of their own.
var said = []struct {
	piece
	words []string
}{
	{piece{wish: Wish{Kind: Movie}}, []string{"filme", "filmes", "movie", "movies", "longa", "longas"}},
	{piece{wish: Wish{Kind: Series}}, []string{"serie", "series", "seriado", "seriados", "minisserie", "minisseries"}},
	{piece{wish: Wish{Genres: []string{"animation"}, Country: "JP"}}, []string{"anime", "animes"}},
	{piece{wish: Wish{Kind: Series, Country: "KR"}}, []string{"dorama", "doramas", "k drama", "k dramas", "kdrama", "kdramas"}},
	{piece{wish: Wish{Genres: []string{"comedy", "romance"}}}, []string{"comedia romantica", "comedias romanticas"}},
	{piece{wish: Wish{Order: Best}}, []string{"melhor", "melhores", "mais bem avaliados", "mais bem avaliadas", "bem avaliados", "bem avaliadas", "premiados", "premiadas", "imperdiveis"}},
	{piece{wish: Wish{Order: New}}, []string{"novo", "novos", "nova", "novas", "recente", "recentes", "lancamento", "lancamentos", "estreia", "estreias"}},
	{piece{wish: Wish{Order: Popular}}, []string{"mais vistos", "mais vistas", "mais assistidos", "mais assistidas", "popular", "populares", "em alta", "famoso", "famosos", "famosa", "famosas", "bombando"}},
	{piece{wish: Wish{To: classicsUntil, Order: Best}}, []string{"classico", "classicos", "classica", "classicas", "antigo", "antigos", "antiga", "antigas"}},
	{piece{wish: Wish{Short: true}}, []string{"curto", "curtos", "curta", "curtas", "curtinho", "curtinhos", "rapido", "rapidos", "rapidinho", "rapidinhos"}},
	{piece{role: who}, []string{"com", "estrelado por", "estrelados por", "estrelada por", "estreladas por", "dirigido por", "dirigidos por", "dirigida por", "dirigidas por",
		"do ator", "da atriz", "do diretor", "da diretora", "com o ator", "com a atriz", "ator", "atriz", "diretor", "diretora"}},
	{piece{role: like}, []string{"parecido com", "parecidos com", "parecida com", "parecidas com", "parecido", "parecidos", "parecida", "parecidas", "tipo", "igual", "iguais a", "igual a", "igual ao",
		"semelhante a", "semelhantes a", "no estilo de", "no estilo", "estilo", "na pegada de", "na mesma pegada de", "como"}},
	{piece{role: filler}, []string{
		"o", "a", "os", "as", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das", "e", "em", "no", "na", "nos", "nas", "para", "pra", "por", "que", "sobre", "ou",
		"algum", "alguma", "alguns", "algumas", "bom", "boa", "bons", "boas", "legal", "legais", "mais", "muito", "bem", "ano",
		"eu", "me", "quero", "queria", "ver", "assistir", "procurar", "procure", "procura", "buscar", "busca", "busque", "mostrar", "mostra", "mostre", "achar", "ache", "coloca", "coloque", "abrir", "abre", "abra", "toca", "tocar", "passar",
		"dublado", "dublados", "dublada", "dubladas", "legendado", "legendados", "legendada", "legendadas", "completo", "completos", "completa", "completas", "online", "hoje", "agora", "favor", "tem", "tenha",
		"catalogo", "lista", "vision", "tv",
	}},
}
