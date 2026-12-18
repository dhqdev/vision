package addons

// RegistryEntry describes a well-known add-on that users can install with one
// click. The live manifest is always fetched from TransportURL at install time;
// the metadata here is only used to list, filter and rank add-ons.
type RegistryEntry struct {
	ID                    string   `json:"id"`
	Name                  string   `json:"name"`
	Description           string   `json:"description"`
	TransportURL          string   `json:"transportUrl,omitempty"`
	Homepage              string   `json:"homepage,omitempty"`
	Categories            []string `json:"categories"`
	Types                 []string `json:"types"`
	Resources             []string `json:"resources"`
	Languages             []string `json:"languages,omitempty"`
	Popularity            int      `json:"popularity"` // 1 = most used
	Official              bool     `json:"official"`
	Protected             bool     `json:"protected"`
	Default               bool     `json:"default"`
	P2P                   bool     `json:"p2p"`
	Configurable          bool     `json:"configurable"`
	ConfigurationRequired bool     `json:"configurationRequired"`
	SelfHosted            bool     `json:"selfHosted"`
	Notes                 string   `json:"notes,omitempty"`
}

// Categories.
const (
	CatOfficial  = "official"
	CatCatalogs  = "catalogs"
	CatMetadata  = "metadata"
	CatStreams   = "streams"
	CatSubtitles = "subtitles"
	CatAnime     = "anime"
	CatDebrid    = "debrid"
	CatTorrent   = "torrent"
	CatBrazil    = "brasil"
	CatTV        = "tv"
)

// Curated is the built-in catalog of popular add-ons.
//
// Sources: Stremio's official add-on list (github.com/Stremio/stremio-official-addons),
// the default instance URLs maintained in AIOStreams' presets
// (github.com/Viren070/AIOStreams, packages/core/src/config/schema/presets.ts),
// and each add-on's own repository. Popularity follows the 2026 community
// consensus: Torrentio, AIOStreams, Comet and MediaFusion lead stream sources;
// Cinemeta, Kitsu, TMDB and Streaming Catalogs lead catalogs.
var Curated = []RegistryEntry{
	// Official Stremio add-ons ------------------------------------------------
	{
		ID: "cinemeta", Name: "Cinemeta", Popularity: 1,
		Description:  "Catálogo e metadados oficiais de filmes e séries (IMDb). Base para quase todos os outros addons.",
		TransportURL: "https://v3-cinemeta.strem.io/manifest.json",
		Categories:   []string{CatOfficial, CatCatalogs, CatMetadata},
		Types:        []string{"movie", "series"}, Resources: []string{"catalog", "meta", "addon_catalog"},
		Official: true, Protected: true, Default: true,
	},
	{
		ID: "opensubtitles-v3", Name: "OpenSubtitles v3", Popularity: 2,
		Description:  "Legendas oficiais do OpenSubtitles para filmes e séries, inclusive em português (pob/por).",
		TransportURL: "https://opensubtitles-v3.strem.io/manifest.json",
		Categories:   []string{CatOfficial, CatSubtitles},
		Types:        []string{"movie", "series"}, Resources: []string{"subtitles"},
		Official: true, Default: true,
	},
	{
		ID: "watchhub", Name: "WatchHub", Popularity: 14,
		Description:  "Mostra em quais serviços oficiais (Netflix, Prime Video, Disney+...) o título está disponível.",
		TransportURL: "https://watchhub.strem.io/manifest.json",
		Categories:   []string{CatOfficial, CatStreams},
		Types:        []string{"movie", "series"}, Resources: []string{"stream"},
		Official: true, Default: true,
	},
	{
		ID: "youtube", Name: "YouTube", Popularity: 15,
		Description:  "Canais do YouTube como catálogo (tipo channel).",
		TransportURL: "https://v3-channels.strem.io/manifest.json",
		Categories:   []string{CatOfficial, CatCatalogs},
		Types:        []string{"channel"}, Resources: []string{"catalog", "meta"},
		Official: true, Default: true,
	},
	{
		ID: "public-domain-movies", Name: "Public Domain Movies", Popularity: 20,
		Description:  "Filmes em domínio público com streams HTTP diretos (ótimo para testar o player).",
		TransportURL: "https://caching.stremio.net/publicdomainmovies.now.sh/manifest.json",
		Categories:   []string{CatOfficial, CatCatalogs, CatStreams},
		Types:        []string{"movie"}, Resources: []string{"catalog", "stream"},
		Official: true, Default: true,
	},

	// Stream sources ----------------------------------------------------------
	{
		ID: "torrentio", Name: "Torrentio", Popularity: 3,
		Description:  "O addon de streams mais usado: torrents de vários provedores, com suporte a Debrid (Real-Debrid, AllDebrid, TorBox...).",
		TransportURL: "https://torrentio.strem.fun/manifest.json",
		Homepage:     "https://torrentio.strem.fun/configure",
		Categories:   []string{CatStreams, CatTorrent, CatDebrid},
		Types:        []string{"movie", "series", "anime"}, Resources: []string{"stream", "catalog", "meta"},
		P2P: true, Configurable: true,
		Notes: "Sem Debrid os streams são P2P (BitTorrent) e expõem seu IP aos peers.",
	},
	{
		ID: "aiostreams", Name: "AIOStreams", Popularity: 4,
		Description: "Meta-addon: consulta vários addons em paralelo, remove duplicados e entrega uma lista única filtrada e ordenada.",
		Homepage:    "https://github.com/Viren070/AIOStreams",
		Categories:  []string{CatStreams, CatDebrid},
		Types:       []string{"movie", "series", "anime"}, Resources: []string{"stream", "catalog", "meta", "subtitles"},
		Configurable: true, ConfigurationRequired: true, SelfHosted: true,
		Notes: "Precisa de uma instância própria (self-hosted ou ElfHosted). Cole a URL do manifest gerada na configuração.",
	},
	{
		ID: "comet", Name: "Comet", Popularity: 5,
		Description:  "Addon de torrents/Debrid leve e rápido, alternativa popular ao Torrentio.",
		TransportURL: "https://comet.feels.legal/manifest.json",
		Homepage:     "https://github.com/g0ldyy/comet",
		Categories:   []string{CatStreams, CatTorrent, CatDebrid},
		Types:        []string{"movie", "series", "anime"}, Resources: []string{"stream"},
		P2P: true, Configurable: true,
	},
	{
		ID: "mediafusion", Name: "MediaFusion", Popularity: 6,
		Description:  "Addon universal para filmes, séries, TV ao vivo e esportes, forte em conteúdo regional.",
		TransportURL: "https://mediafusion.elfhosted.com/manifest.json",
		Homepage:     "https://github.com/mhdzumair/MediaFusion",
		Categories:   []string{CatStreams, CatTorrent, CatDebrid, CatTV},
		Types:        []string{"movie", "series", "tv", "events"}, Resources: []string{"stream", "catalog", "meta"},
		P2P: true, Configurable: true,
	},
	{
		ID: "jackettio", Name: "Jackettio", Popularity: 10,
		Description:  "Resolve streams usando Jackett e um serviço Debrid.",
		TransportURL: "https://jackettio.elfhosted.com/manifest.json",
		Homepage:     "https://github.com/arvida42/jackettio",
		Categories:   []string{CatStreams, CatDebrid},
		Types:        []string{"movie", "series"}, Resources: []string{"stream"},
		Configurable: true, ConfigurationRequired: true,
	},
	{
		ID: "torbox", Name: "TorBox", Popularity: 11,
		Description:  "Streams de torrent e usenet para assinantes do TorBox.",
		TransportURL: "https://stremio.torbox.app/manifest.json",
		Homepage:     "https://torbox.app",
		Categories:   []string{CatStreams, CatDebrid},
		Types:        []string{"movie", "series"}, Resources: []string{"stream"},
		Configurable: true, ConfigurationRequired: true,
	},
	{
		ID: "peerflix", Name: "Peerflix", Popularity: 12,
		Description:  "Streams em espanhol e inglês para filmes e séries, com suporte a Debrid.",
		TransportURL: "https://addon.peerflix.mov/manifest.json",
		Categories:   []string{CatStreams, CatTorrent, CatDebrid},
		Types:        []string{"movie", "series"}, Resources: []string{"stream"},
		Languages: []string{"es", "en"},
		P2P:       true, Configurable: true,
	},
	{
		ID: "brazuca-torrents", Name: "Brazuca Torrents", Popularity: 13,
		Description:  "Streams de filmes e séries dublados em português do Brasil.",
		TransportURL: "https://94c8cb9f702d-brazuca-torrents.baby-beamup.club/manifest.json",
		Categories:   []string{CatStreams, CatTorrent, CatBrazil},
		Types:        []string{"movie", "series"}, Resources: []string{"stream"},
		Languages: []string{"pt-BR"},
		P2P:       true, Configurable: true,
	},
	{
		ID: "orion", Name: "Orion", Popularity: 18,
		Description:  "Streams indexados pelo Orion (torrent, usenet e hosters). Requer chave Orion.",
		TransportURL: "https://5a0d1888fa64-orion.baby-beamup.club/manifest.json",
		Categories:   []string{CatStreams, CatDebrid},
		Types:        []string{"movie", "series"}, Resources: []string{"stream"},
		Configurable: true, ConfigurationRequired: true,
	},
	{
		ID: "debridio", Name: "Debridio", Popularity: 19,
		Description:  "Streams de torrent via provedores Debrid.",
		TransportURL: "https://addon.debridio.com/manifest.json",
		Categories:   []string{CatStreams, CatDebrid},
		Types:        []string{"movie", "series"}, Resources: []string{"stream"},
		Configurable: true, ConfigurationRequired: true,
	},
	{
		ID: "torrentsdb", Name: "TorrentsDB", Popularity: 21,
		Description:  "Streams de torrent de provedores indexados.",
		TransportURL: "https://torrentsdb.com/manifest.json",
		Categories:   []string{CatStreams, CatTorrent},
		Types:        []string{"movie", "series"}, Resources: []string{"stream"},
		P2P: true, Configurable: true,
	},

	// Catalogs & metadata -------------------------------------------------------
	{
		ID: "anime-kitsu", Name: "Anime Kitsu", Popularity: 7,
		Description:  "Catálogo e metadados de animes (Kitsu), usado pelos addons de anime.",
		TransportURL: "https://anime-kitsu.strem.fun/manifest.json",
		Categories:   []string{CatCatalogs, CatMetadata, CatAnime},
		Types:        []string{"anime", "movie", "series"}, Resources: []string{"catalog", "meta"},
		Default: true,
	},
	{
		ID: "tmdb", Name: "The Movie Database (TMDB)", Popularity: 8,
		Description:  "Metadados e catálogos do TMDB em mais de 200 idiomas (configure pt-BR na página do addon).",
		TransportURL: "https://94c8cb9f702d-tmdb-addon.baby-beamup.club/manifest.json",
		Homepage:     "https://github.com/mrcanelas/tmdb-addon",
		Categories:   []string{CatCatalogs, CatMetadata, CatBrazil},
		Types:        []string{"movie", "series"}, Resources: []string{"catalog", "meta"},
		Configurable: true,
	},
	{
		ID: "streaming-catalogs", Name: "Streaming Catalogs", Popularity: 9,
		Description:  "Catálogos do que está em Netflix, Prime Video, Disney+, Max, Apple TV+ e outros.",
		TransportURL: "https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/manifest.json",
		Homepage:     "https://github.com/rleroi/Stremio-Streaming-Catalogs-Addon",
		Categories:   []string{CatCatalogs},
		Types:        []string{"movie", "series"}, Resources: []string{"catalog"},
		Configurable: true,
	},
	{
		ID: "torrent-catalogs", Name: "Torrent Catalogs", Popularity: 16,
		Description:  "Catálogos de filmes, séries e animes mais semeados.",
		TransportURL: "https://torrent-catalogs.strem.fun/manifest.json",
		Categories:   []string{CatCatalogs},
		Types:        []string{"movie", "series", "anime"}, Resources: []string{"catalog"},
	},
	{
		ID: "anime-catalogs", Name: "Anime Catalogs", Popularity: 17,
		Description:  "Catálogos de anime do MyAnimeList, AniList, AniDB, Kitsu e outros.",
		TransportURL: "https://1fe84bc728af-stremio-anime-catalogs.baby-beamup.club/manifest.json",
		Categories:   []string{CatCatalogs, CatAnime},
		Types:        []string{"anime", "series", "movie"}, Resources: []string{"catalog"},
	},
	{
		ID: "tmdb-collections", Name: "TMDB Collections", Popularity: 22,
		Description:  "Catálogos de coleções e franquias do TMDB.",
		TransportURL: "https://61ab9c85a149-tmdb-collections.baby-beamup.club/manifest.json",
		Categories:   []string{CatCatalogs},
		Types:        []string{"movie"}, Resources: []string{"catalog", "meta"},
	},
	{
		ID: "marvel-universe", Name: "Marvel Universe", Popularity: 25,
		Description:  "Catálogos do Universo Marvel por data de lançamento, filmes, séries e animações.",
		TransportURL: "https://addon-marvel.gonp.deno.net/manifest.json",
		Categories:   []string{CatCatalogs},
		Types:        []string{"movie", "series"}, Resources: []string{"catalog"},
	},
	{
		ID: "star-wars-universe", Name: "Star Wars Universe", Popularity: 26,
		Description:  "Catálogos de Star Wars por saga, série e era.",
		TransportURL: "https://addon-star-wars-u9e3.onrender.com/manifest.json",
		Categories:   []string{CatCatalogs},
		Types:        []string{"movie", "series"}, Resources: []string{"catalog"},
	},
	{
		ID: "dc-universe", Name: "DC Universe", Popularity: 27,
		Description:  "Catálogos do Universo DC por data de lançamento, filmes, séries e animações.",
		TransportURL: "https://addon-dc-cq85.onrender.com/manifest.json",
		Categories:   []string{CatCatalogs},
		Types:        []string{"movie", "series"}, Resources: []string{"catalog"},
	},

	// Subtitles -------------------------------------------------------------------
	{
		ID: "subsource", Name: "SubSource", Popularity: 23,
		Description:  "Legendas do SubSource.",
		TransportURL: "https://subsource.strem.top/manifest.json",
		Categories:   []string{CatSubtitles},
		Types:        []string{"movie", "series"}, Resources: []string{"subtitles"},
		Configurable: true,
	},
	{
		ID: "subdl", Name: "SubDL", Popularity: 24,
		Description:  "Legendas do SubDL (requer chave de API gratuita).",
		TransportURL: "https://subdl.strem.top/manifest.json",
		Categories:   []string{CatSubtitles},
		Types:        []string{"movie", "series"}, Resources: []string{"subtitles"},
		Configurable: true, ConfigurationRequired: true,
	},
	{
		ID: "opensubtitles-pro", Name: "OpenSubtitles V3 Pro", Popularity: 28,
		Description:  "Legendas do OpenSubtitles com seleção de idiomas e mais recursos.",
		TransportURL: "https://opensubtitles.stremio.homes/manifest.json",
		Categories:   []string{CatSubtitles},
		Types:        []string{"movie", "series"}, Resources: []string{"subtitles"},
		Configurable: true,
	},
	{
		ID: "subhero", Name: "SubHero", Popularity: 29,
		Description:  "Legendas com filtro de idioma, cache e conversão de formato (Wyzie API).",
		TransportURL: "https://subhero.chromeknight.dev/manifest.json",
		Categories:   []string{CatSubtitles},
		Types:        []string{"movie", "series"}, Resources: []string{"subtitles"},
		Configurable: true,
	},
}

// CuratedByID returns a curated entry.
func CuratedByID(id string) (RegistryEntry, bool) {
	for _, e := range Curated {
		if e.ID == id {
			return e, true
		}
	}
	return RegistryEntry{}, false
}

// CuratedByURL returns the curated entry with that transport URL.
func CuratedByURL(u string) (RegistryEntry, bool) {
	for _, e := range Curated {
		if e.TransportURL != "" && e.TransportURL == u {
			return e, true
		}
	}
	return RegistryEntry{}, false
}
