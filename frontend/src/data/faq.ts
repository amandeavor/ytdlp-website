export type FaqCategory =
  | 'general'
  | 'installation'
  | 'usage'
  | 'supported-sites'
  | 'troubleshooting'
  | 'advanced';

export interface FaqCategoryMeta {
  id: FaqCategory;
  label: string;
  summary: string;
}

export interface FaqItem {
  category: FaqCategory;
  question: string;
  answer: string;
}

export const faqCategories: FaqCategoryMeta[] = [
  { id: 'general', label: 'General', summary: 'General' },
  { id: 'installation', label: 'Installation', summary: 'Installation' },
  { id: 'usage', label: 'Usage', summary: 'Usage' },
  { id: 'supported-sites', label: 'Supported Sites', summary: 'Supported Sites' },
  { id: 'troubleshooting', label: 'Troubleshooting', summary: 'Troubleshooting' },
  { id: 'advanced', label: 'Advanced', summary: 'Advanced' },
];

export const faqItems: FaqItem[] = [
  // ---------- General ----------
  {
    category: 'general',
    question: 'Is yt-dlp free?',
    answer:
      'Yes. yt-dlp is free and open source, released into the public domain under the Unlicense. There are no accounts, no paid tiers and no usage fees.',
  },
  {
    category: 'general',
    question: 'What is the difference between yt-dlp and youtube-dl?',
    answer:
      'yt-dlp is a community-maintained fork of youtube-dl. It keeps the same command-line interface but adds thousands of extractor fixes, faster releases, better format selection, SponsorBlock support, improved performance and many options that youtube-dl does not have. youtube-dl development has largely stalled, while yt-dlp is actively maintained.',
  },
  {
    category: 'general',
    question: 'How do I install yt-dlp?',
    answer:
      'The usual way is pip: python3 -m pip install -U "yt-dlp[default]". Prebuilt standalone binaries for Windows, macOS and Linux are on the releases page, and package managers such as Homebrew, winget, Scoop and apt also carry it. Install ffmpeg as well if you want to merge separate video and audio streams.',
  },
  {
    category: 'general',
    question: 'Can I download videos from YouTube?',
    answer:
      'yt-dlp supports YouTube, including videos, shorts, playlists and live streams once they have finished. Only download content you own or that you have permission to download, and respect YouTube’s terms of service and the copyright of the uploader.',
  },
  {
    category: 'general',
    question: 'Where can I get the latest version?',
    answer:
      'The newest release is always at github.com/yt-dlp/yt-dlp/releases. If you installed with pip, run python3 -m pip install -U yt-dlp. If you use a binary, run yt-dlp -U, or download the new build from the releases page.',
  },
  {
    category: 'general',
    question: 'Why is my download incomplete?',
    answer:
      'Incomplete downloads are almost always caused by an unstable connection, rate limiting from the site, or a format that has expired since the page was loaded. Update yt-dlp first, retry the download, and if it keeps failing add --retries 10 --fragment-retries 10. Long downloads over a flaky connection can also be resumed with --continue.',
  },

  // ---------- Installation ----------
  {
    category: 'installation',
    question: 'What is the recommended install method?',
    answer:
      'Use pip inside a virtual environment: python3 -m venv .venv, activate it, then python3 -m pip install -U "yt-dlp[default]". The [default] extra pulls in the optional dependencies that yt-dlp uses for the best results.',
  },
  {
    category: 'installation',
    question: 'Can I install it without Python?',
    answer:
      'Yes. Every release ships self-contained binaries for Windows, macOS and Linux. Download the file for your platform, make it executable on macOS or Linux, and run it directly. No Python installation is needed.',
  },
  {
    category: 'installation',
    question: 'Do I need ffmpeg?',
    answer:
      'Not for every download, but you do need it to merge separate video and audio streams, to convert audio to another format, or to embed thumbnails and subtitles. Install ffmpeg and make sure it is on your PATH, or point yt-dlp at it with --ffmpeg-location.',
  },
  {
    category: 'installation',
    question: 'How do I update yt-dlp?',
    answer:
      'Run python3 -m pip install -U yt-dlp for a pip install, yt-dlp -U for a standalone binary, or your package manager’s upgrade command. Updating is the single most common fix for extraction errors, so do it before reporting a problem.',
  },

  // ---------- Usage ----------
  {
    category: 'usage',
    question: 'What is the basic command?',
    answer:
      'Run yt-dlp followed by a URL: yt-dlp "https://www.youtube.com/watch?v=…". yt-dlp picks a sensible format and saves the file in the current directory. Run yt-dlp --help to see every option.',
  },
  {
    category: 'usage',
    question: 'How do I choose the quality?',
    answer:
      'Use -f with a format selector. For example -f "bv*[height<=1080]+ba/b[height<=1080]" downloads the best video up to 1080p plus the best audio and merges them. -S "res:1080" is a shorter way to sort formats by resolution.',
  },
  {
    category: 'usage',
    question: 'How do I download audio only?',
    answer:
      'Use -x to extract the audio and --audio-format to convert it: yt-dlp -x --audio-format mp3 URL. Drop --audio-format to keep the original stream without re-encoding.',
  },
  {
    category: 'usage',
    question: 'How do I download subtitles?',
    answer:
      'Add --write-subs (or --write-auto-subs for automatic captions) and --sub-langs to pick languages, for example --sub-langs "en.*". Add --embed-subs to mux them into the video file instead of writing separate files.',
  },
  {
    category: 'usage',
    question: 'How do I download a playlist?',
    answer:
      'Pass the playlist URL and yt-dlp downloads every entry. Use --playlist-items 1-10 to limit the range, or --no-playlist to download only the single video a link points at.',
  },

  // ---------- Supported sites ----------
  {
    category: 'supported-sites',
    question: 'How many sites are supported?',
    answer:
      'yt-dlp ships well over a thousand dedicated extractors, and its generic extractor handles many more sites that publish standard media tags. YouTube, Vimeo, TikTok, Instagram, Facebook, X, SoundCloud, Reddit and Bilibili are among the best supported.',
  },
  {
    category: 'supported-sites',
    question: 'How can I check whether a site is supported?',
    answer:
      'Run yt-dlp --list-extractors to print every supported site and extractor name. The full list is also published in supportedsites.md in the yt-dlp repository.',
  },
  {
    category: 'supported-sites',
    question: 'Why does an unsupported link still download?',
    answer:
      'When no dedicated extractor matches, yt-dlp falls back to its generic extractor, which looks for direct media links, Open Graph data and embedded players. It often works, but quality options and metadata can be limited.',
  },
  {
    category: 'supported-sites',
    question: 'A site stopped working. What now?',
    answer:
      'Update yt-dlp first, since extractor fixes ship constantly. If it still fails, the site has most likely changed its player or added protection. Search the issue tracker, and open a new issue with the URL and the full output from yt-dlp -v if the problem is not reported yet.',
  },

  // ---------- Troubleshooting ----------
  {
    category: 'troubleshooting',
    question: 'I get HTTP 403 or “unable to download video data”.',
    answer:
      'This usually means the site is throttling or rejecting the request. Try updating yt-dlp, then pass cookies from your browser with --cookies-from-browser firefox (or chrome, edge, safari). If it only fails for some videos, the format may need a different client: try --extractor-args "youtube:player_client=web".',
  },
  {
    category: 'troubleshooting',
    question: 'yt-dlp says ffmpeg is not installed.',
    answer:
      'Install ffmpeg and put it on your PATH, or point yt-dlp at it explicitly with --ffmpeg-location /path/to/ffmpeg. Without ffmpeg, yt-dlp can still download single-file formats but cannot merge separate video and audio streams.',
  },
  {
    category: 'troubleshooting',
    question: 'Downloads are extremely slow.',
    answer:
      'Sites often throttle a single connection. Try reducing concurrency with -N 4, limiting the rate with -r 2M to stay under a throttle threshold, or choosing a smaller format. A slow disk or a VPN can also be the cause.',
  },
  {
    category: 'troubleshooting',
    question: 'Why does this website stop at 1080p and 250 MB?',
    answer:
      'This interface runs yt-dlp on a free server with 512 MB of memory and one job at a time. To stay inside those limits it caps output at 1080p and 250 MB per download and refuses a second simultaneous download. The command-line tool has no such limits.',
  },

  // ---------- Advanced ----------
  {
    category: 'advanced',
    question: 'Can I save my options in a config file?',
    answer:
      'Yes. Put one option per line in a configuration file and yt-dlp will load it automatically. The default locations are ~/.config/yt-dlp/config on Linux, ~/Library/Application Support/yt-dlp/config on macOS and %APPDATA%\\yt-dlp\\config on Windows. Use --config-locations to load a different file.',
  },
  {
    category: 'advanced',
    question: 'How do I control the output file name?',
    answer:
      'Use -o with an output template, for example -o "%(uploader)s/%(title)s [%(id)s].%(ext)s". Templates can use any metadata field, and -o also accepts absolute paths and archive-friendly patterns.',
  },
  {
    category: 'advanced',
    question: 'Can I skip sponsor segments?',
    answer:
      'Yes. Add --sponsorblock-remove all (or a comma-separated list such as sponsor,selfpromo) to cut those segments using SponsorBlock data. This requires ffmpeg because the file is re-muxed.',
  },
  {
    category: 'advanced',
    question: 'How do I avoid downloading the same video twice?',
    answer:
      'Use an archive file: --download-archive archive.txt records the ID of every finished download, and later runs skip those IDs. It works with playlists and channels as well.',
  },
];
