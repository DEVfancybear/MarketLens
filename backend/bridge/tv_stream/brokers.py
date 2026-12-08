"""Znani brokerzy i gieldy TradingView — do auto-uzupelniania w CLI."""

FOREX_BROKERS = {
    "FX": "TradingView generyczny feed (domyslny)",
    "OANDA": "OANDA",
    "PEPPERSTONE": "Pepperstone",
    "FOREXCOM": "Forex.com",
    "ICMARKETS": "IC Markets",
    "THINKMARKETS": "ThinkMarkets",
    "VANTAGE": "Vantage",
    "ACTIVTRADES": "ActivTrades",
    "EASYMARKETS": "easyMarkets",
}

CRYPTO_EXCHANGES = {
    "BITSTAMP": "Bitstamp",
    "COINBASE": "Coinbase",
    "BINANCE": "Binance",
    "KRAKEN": "Kraken",
    "BYBIT": "Bybit",
}

STOCK_EXCHANGES = {
    "NASDAQ": "NASDAQ (US)",
    "NYSE": "NYSE (US)",
    "LSE": "London Stock Exchange",
    "XETR": "Xetra (DE)",
    "EURONEXT": "Euronext",
    "TSE": "Tokyo Stock Exchange",
}

INDEX_PREFIXES = {
    "TVC": "TradingView Composite (indeksy)",
    "SP": "S&P Indices",
    "CME": "CME Futures",
    "NYMEX": "NYMEX Futures",
    "CBOT": "CBOT Futures",
}

ALL = {**FOREX_BROKERS, **CRYPTO_EXCHANGES, **STOCK_EXCHANGES, **INDEX_PREFIXES}


def detect_broker(symbol: str) -> str:
    """Wykrywa prefix brokera z symbolu (np. 'OANDA:EURUSD' -> 'OANDA')."""
    if ":" in symbol:
        prefix = symbol.split(":")[0].upper()
        if prefix in ALL:
            return prefix
    return None


def list_brokers(asset_type: str = "forex"):
    """Zwraca liste brokerow dla danego typu aktywow."""
    if asset_type == "forex":
        return FOREX_BROKERS
    elif asset_type == "crypto":
        return CRYPTO_EXCHANGES
    elif asset_type == "stock":
        return STOCK_EXCHANGES
    elif asset_type == "index":
        return INDEX_PREFIXES
    return ALL


def format_broker_table(asset_type: str = "forex") -> str:
    """Formatuje liste brokerow jako tabelke tekstowa."""
    brokers = list_brokers(asset_type)
    lines = [f"{'Prefix':<18} {'Nazwa'}", "-" * 50]
    for prefix, name in brokers.items():
        lines.append(f"{prefix + ':':<18} {name}")
    return "\n".join(lines)
