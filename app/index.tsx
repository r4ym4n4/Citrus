import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  calculateBudget,
  formatDuration,
  parseFrenchAmount,
  parseSavingsPercent,
  SAVINGS_PERCENT,
  type BudgetResult,
  type ParsedAmount,
} from "@/lib/budget";

import { openPayPalSupport, supportUrl } from "@/lib/support";

import { filterCurrencies, currencyNames, isCurrency, isLanguage, localizedCopy, locales, makeMoneyFormatter, substitute, type Currency, type Language } from "@/lib/preferences";

const COLORS = {
  cream: "#FFF4D6",
  paper: "#FFFAEC",
  paperDeep: "#F8EDCF",
  evergreen: "#263B35",
  evergreenMuted: "#61736B",
  orange: "#D55E24",
  orangePale: "#FBE4D1",
  line: "#E8DDBF",
  white: "#FFFDF7",
  error: "#A53E2A",
  errorPale: "#FBE3D8",
  positive: "#D1E6C2",
  inkLight: "#E7EFDF",
};

const STORAGE_KEY = "argent-quotidien.inputs.v1";
function capitalize(value: string, locale: string): string {
  return value.length ? value[0].toLocaleUpperCase(locale) + value.slice(1) : value;
}

function inputError(result: ParsedAmount, isCredit: boolean, copy: typeof localizedCopy.fr): string | null {
  if (!result.ok) return copy.invalidAmount;
  if (isCredit && result.value < 0) return copy.creditError;
  return null;
}

type AmountFieldProps = {
  label: string;
  value: string;
  hint: string;
  error: string | null;
  inputRef?: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  onChangeText: (value: string) => void;
  onSubmitEditing?: () => void;
  unit?: string;
  language: Language;
  testID?: string;
};

function AmountField({
  label,
  value,
  hint,
  error,
  inputRef,
  onChangeText,
  onSubmitEditing,
  unit = "$",
  language,
  testID,
}: AmountFieldProps) {
  return (
    <View style={styles.fieldBlock}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={[styles.inputShell, error ? styles.inputShellError : null]}>
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          accessibilityHint={unit === "%" ? localizedCopy[language].percentA11y : localizedCopy[language].moneyA11y}
          value={value}
          onChangeText={onChangeText}
          keyboardType="decimal-pad"
          inputMode="decimal"
          returnKeyType={onSubmitEditing ? "next" : "done"}
          onSubmitEditing={onSubmitEditing}
          placeholder="0,00"
          placeholderTextColor="#8E9A92"
          selectTextOnFocus
          style={styles.input}
          maxLength={unit === "%" ? 6 : 18}
          autoCorrect={false}
          autoCapitalize="none"
          testID={testID}
        />
        <Text style={styles.currencySuffix}>{unit}</Text>
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.fieldError}>
          {error}
        </Text>
      ) : (
        <Text style={styles.fieldHint}>{hint}</Text>
      )}
    </View>
  );
}

type MetricProps = {
  label: string;
  value: string;
  detail: string;
  accent?: "orange" | "ink" | "muted";
  testID?: string;
};

function MetricCard({ label, value, detail, accent = "ink", testID }: MetricProps) {
  return (
    <View style={styles.metricCard} testID={testID}>
      <View style={[styles.metricMark, accent === "orange" ? styles.metricMarkOrange : null]} />
      <Text style={styles.metricLabel}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.76} style={styles.metricValue}>
        {value}
      </Text>
      <Text style={styles.metricDetail}>{detail}</Text>
    </View>
  );
}

function getPaceMessage(result: BudgetResult | null, copy: typeof localizedCopy.fr, formatMoney: (value:number)=>string, language:Language): { title: string; detail: string; tone: "ahead" | "behind" | "level" } {
  if (!result) return { title: copy.fixAmounts, detail: copy.invalidDetails, tone:"level" };
  if (result.pacedAvailability < 0) {
    if (result.timeToEquilibriumSeconds !== null) {
      let duration = formatDuration(result.timeToEquilibriumSeconds);
      if (duration && language !== "fr") duration = duration.replace(" j ", " d ");
      return {title:copy.behind,detail:duration ? substitute(copy.returnsIn,{duration}) : copy.notCalculable,tone:"behind"};
    }
    return {title:copy.behind,detail:copy.noReturn,tone:"behind"};
  }
  if(result.pacedAvailability>0) return {title:copy.ahead,detail:substitute(copy.margin,{amount:formatMoney(result.pacedAvailability)}),tone:"ahead"};
  return {title:copy.balanced,detail:copy.balancedDetail,tone:"level"};
}

export default function BudgetScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const creditRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const savingsRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [balanceText, setBalanceText] = useState("0");
  const [creditText, setCreditText] = useState("0");
  // null = original exact 21/144 rule (old installations migrate automatically).
  const [savingsText, setSavingsText] = useState<string | null>(null);
  const [language,setLanguage] = useState<Language>("fr");
  const [currency,setCurrency] = useState<Currency>("CAD");
  const [settingsOpen,setSettingsOpen] = useState(false);
  const [currencyQuery,setCurrencyQuery] = useState("");
  const [supportOpening, setSupportOpening] = useState(false);
  const [supportFailed, setSupportFailed] = useState(false);
  const supportBusy = useRef(false);
  const copy = localizedCopy[language];
  const locale = locales[language];
  const formatMoney = useMemo(()=>makeMoneyFormatter(language,currency),[language,currency]);
  const savingsPercentLabel = SAVINGS_PERCENT.toLocaleString(locale,{minimumFractionDigits:2,maximumFractionDigits:2});
  const dateFormatter=useMemo(()=>new Intl.DateTimeFormat(locale,{weekday:"long",day:"numeric",month:"long"}),[locale]);
  const [hydrated, setHydrated] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        if (!mounted) return;
        if (saved) {
          try {
            const parsed = JSON.parse(saved) as { balance?: unknown; credit?: unknown; savings?: unknown; language?: unknown; currency?: unknown };
            if (typeof parsed.balance === "string") setBalanceText(parsed.balance);
            if (typeof parsed.credit === "string") setCreditText(parsed.credit);
            if (typeof parsed.savings === "string") setSavingsText(parsed.savings);
            if (isLanguage(parsed.language)) setLanguage(parsed.language);
            if (isCurrency(parsed.currency)) setCurrency(parsed.currency);
          } catch {
            // A malformed local cache falls back to the safe zero defaults.
          }
        }
        setHydrated(true);
      })
      .catch(() => {
        if (!mounted) return;
        setStorageError(true);
        setHydrated(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ balance: balanceText, credit: creditText, savings: savingsText, language, currency }))
        .then(() => setStorageError(false))
        .catch(() => setStorageError(true));
    }, 250);
    return () => clearTimeout(timer);
  }, [balanceText, creditText, savingsText, language, currency, hydrated]);

  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = setInterval(refresh, 1000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  const balance = useMemo(() => parseFrenchAmount(balanceText), [balanceText]);
  const credit = useMemo(() => parseFrenchAmount(creditText), [creditText]);
  const savings = useMemo(() => savingsText === null ? null : parseSavingsPercent(savingsText), [savingsText]);
  const savingsError = savings && !savings.ok ? copy.invalidPercent : null;
  const balanceError = inputError(balance, false, copy);
  const creditError = inputError(credit, true, copy);
  const result = useMemo(
    () =>
      balance.ok && credit.ok && credit.value >= 0 && (savings === null || savings.ok)
        ? calculateBudget(balance.value, credit.value, now, savings === null ? null : savings.value)
        : null,
    [balance, credit, now, savings],
  );
  const paceMessage = getPaceMessage(result,copy,formatMoney,language);
  const dateLabel = capitalize(dateFormatter.format(now),locale);
  const monthProgress = result ? Math.round(result.monthElapsedFraction * 100) : 0;
  const heroFontSize = width < 360 ? 38 : 44;
  const remainingLabel = result
    ? (result.daysRemaining === 1 ? copy.remainingOne : substitute(copy.remainingMany,{n:result.daysRemaining}))
    : copy.pending;

  const focusCredit = useCallback(() => creditRef.current?.focus(), []);
  const focusSavings = useCallback(() => savingsRef.current?.focus(), []);
  const savingsLabel = savingsText === null ? savingsPercentLabel : savings?.ok ? savings.value.toLocaleString(locale, {maximumFractionDigits: 2}) : "—";

  const handleSupportPress = useCallback(async () => {
    if (!supportUrl || supportBusy.current) return;
    supportBusy.current = true;
    setSupportOpening(true);
    setSupportFailed(false);
    const status = await openPayPalSupport(supportUrl, (url) => Linking.openURL(url));
    supportBusy.current = false;
    setSupportOpening(false);
    if (status !== "opened") setSupportFailed(true);
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <Modal visible={settingsOpen} transparent animationType="fade" onRequestClose={()=>setSettingsOpen(false)}>
        <View style={{flex:1,justifyContent:"center",alignItems:"center",backgroundColor:"#263B357A",padding:20}}>
          <View accessibilityViewIsModal style={{width:"100%",maxWidth:440,maxHeight:"90%",backgroundColor:COLORS.paper,borderRadius:24,padding:22}}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={{fontSize:24,fontWeight:"800",color:COLORS.evergreen,marginBottom:20}}>{copy.settings}</Text>
              <Text style={{fontWeight:"700",color:COLORS.evergreen,marginBottom:8}}>{copy.language}</Text>
              {([["fr","Français"],["en","English"],["es","Español"]] as const).map(([code,label])=>(
                <Pressable key={code} accessibilityRole="radio" accessibilityState={{checked:language===code}} onPress={()=>setLanguage(code)} style={{minHeight:44,padding:12,marginBottom:7,borderRadius:10,backgroundColor:language===code?COLORS.orangePale:COLORS.paperDeep,borderWidth:1,borderColor:language===code?COLORS.orange:COLORS.line}}>
                  <Text style={{fontWeight:"700",color:COLORS.evergreen}}>{language===code?"✓ ":""}{label}</Text>
                </Pressable>
              ))}
              <View style={{marginTop:16,padding:14,borderRadius:14,backgroundColor:COLORS.paperDeep,borderWidth:1,borderColor:COLORS.line}}>
                <Text style={{fontWeight:"700",fontSize:16,color:COLORS.evergreen,marginBottom:6}}>{copy.supportTitle}</Text>
                <Text style={{color:COLORS.evergreenMuted,lineHeight:20}}>{copy.supportDescription}</Text>
                <Pressable
                  testID="paypal-support"
                  accessibilityRole="button"
                  accessibilityLabel={copy.supportButton}
                  accessibilityHint={copy.supportHint}
                  accessibilityState={{disabled:!supportUrl || supportOpening,busy:supportOpening}}
                  disabled={!supportUrl || supportOpening}
                  onPress={handleSupportPress}
                  style={({pressed})=>({minHeight:48,marginTop:12,paddingHorizontal:12,alignItems:"center",justifyContent:"center",borderRadius:12,backgroundColor:COLORS.evergreen,opacity:!supportUrl || supportOpening || pressed?0.55:1})}
                >
                  <Text style={{color:COLORS.white,fontWeight:"700"}}>{supportOpening?copy.supportOpening:copy.supportButton}</Text>
                </Pressable>
                {!supportUrl ? <Text style={{fontSize:12,color:COLORS.evergreenMuted,marginTop:8}}>{copy.supportUnavailable}</Text> : null}
                {supportFailed ? <Text accessibilityRole="alert" style={{fontSize:12,color:COLORS.error,marginTop:8}}>{copy.supportError}</Text> : null}
              </View>
              <Text style={{fontWeight:"700",color:COLORS.evergreen,marginTop:16,marginBottom:8}}>{copy.currency}</Text>
              <TextInput accessibilityLabel={copy.currencySearch} placeholder={copy.currencySearch} placeholderTextColor={COLORS.evergreenMuted}
                value={currencyQuery} onChangeText={setCurrencyQuery} autoCapitalize="characters" autoCorrect={false}
                style={{minHeight:44,marginBottom:12,borderColor:COLORS.line,borderWidth:1,borderRadius:12,paddingHorizontal:12,color:COLORS.evergreen}}/>
              <View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>
                {filterCurrencies(currencyQuery).map(code=>(
                  <Pressable key={code} accessibilityRole="radio" accessibilityState={{checked:currency===code}} onPress={()=>setCurrency(code)} style={{minHeight:44,minWidth:80,padding:12,borderRadius:10,backgroundColor:currency===code?COLORS.orangePale:COLORS.paperDeep,borderWidth:1,borderColor:currency===code?COLORS.orange:COLORS.line}}>
                    <Text style={{fontWeight:"700",color:COLORS.evergreen}}>{currency===code?"✓ ":""}{currencyNames[code]}</Text>
                  </Pressable>
                ))}
              </View>
              {filterCurrencies(currencyQuery).length===0 ? <Text style={{color:COLORS.evergreenMuted}}>{copy.noCurrency}</Text> : null}
              <Text style={{marginTop:10,fontSize:12,color:COLORS.evergreenMuted}}>{copy.currencyNote}</Text>
              <Pressable accessibilityRole="button" onPress={()=>setSettingsOpen(false)} style={{minHeight:48,marginTop:20,alignItems:"center",justifyContent:"center",backgroundColor:COLORS.evergreen,borderRadius:14}}>
                <Text style={{color:COLORS.white,fontWeight:"700"}}>{copy.close}</Text>
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingTop: Math.max(insets.top, 14) + 4,
              paddingBottom: Math.max(insets.bottom, 16) + 24,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.masthead}>
            <View style={styles.brandRow}>
              <View style={styles.brandMark} accessibilityLabel={copy.citrusMark}>
                <View style={styles.brandMarkInner}>
                  <View style={styles.brandWedgeVertical} />
                  <View style={styles.brandWedgeHorizontal} />
                </View>
                <View style={styles.brandLeaf} />
              </View>
              <View style={styles.brandTextBlock}>
                <Text style={styles.brandOverline}>{copy.brand}</Text>
                <Text style={styles.brandName}>Citrus</Text>
              </View>
              <View style={styles.dateBadge}>
                <Text style={styles.dateBadgeText}>{remainingLabel}</Text>
              </View>
            </View>
            <View style={{flexDirection:"row",justifyContent:"space-between",alignItems:"center",marginTop:8}}>
              <Text style={styles.dateText}>{dateLabel}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={copy.settings} onPress={()=>setSettingsOpen(true)} style={{minHeight:44,justifyContent:"center",paddingHorizontal:10,borderRadius:12,borderWidth:1,borderColor:COLORS.line,backgroundColor:COLORS.paper}}>
                <Text style={{fontWeight:"700",color:COLORS.evergreen}}>⚙ {currency}</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.heroCard}>
            <View style={styles.heroTopline}>
              <View style={styles.heroDot} />
              <Text style={styles.heroEyebrow}>{copy.available}</Text>
            </View>
            <Text
              accessibilityLabel={`${copy.availableA11y}: ${result ? formatMoney(result.pacedAvailability) : copy.unavailable}`}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.68}
              style={[styles.heroAmount, { fontSize: heroFontSize }, result && result.pacedAvailability < 0 ? styles.heroAmountNegative : null]}
              testID="paced-availability"
            >
              {result ? formatMoney(result.pacedAvailability) : "—"}
            </Text>
            <Text style={styles.heroStatus}>{paceMessage.title}</Text>
            <Text style={styles.heroDetail}>{paceMessage.detail}</Text>
            <View style={styles.progressBlock}>
              <View style={styles.progressLabelRow}>
                <Text style={styles.progressCaption}>{copy.monthElapsed}</Text>
                <Text style={styles.progressPercent}>{result ? `${monthProgress} %` : "—"}</Text>
              </View>
              <View
                accessibilityRole="progressbar"
                accessibilityLabel={copy.elapsedA11y}
                accessibilityValue={{ min: 0, max: 100, now: result ? monthProgress : 0 }}
                style={styles.progressTrack}
              >
                <View style={[styles.progressFill, { width: `${result ? Math.max(monthProgress, 1) : 0}%` }]} />
              </View>
            </View>
          </View>

          <View style={styles.sectionHeadingRow}>
            <View>
              <Text style={styles.sectionKicker}>{copy.starting}</Text>
              <Text style={styles.sectionTitle}>{copy.amounts}</Text>
            </View>
            {hydrated ? null : <ActivityIndicator size="small" color={COLORS.orange} />}
          </View>

          <View style={styles.inputsCard}>
            <AmountField
              label={copy.balance}
              language={language}
              unit={currency}
              testID="balance-input"
              value={balanceText}
              onChangeText={setBalanceText}
              error={balanceError}
              hint={copy.balanceHint}
              onSubmitEditing={focusCredit}
            />
            <View style={styles.inputSeparator} />
            <AmountField
              inputRef={creditRef}
              label={copy.credit}
              language={language}
              unit={currency}
              testID="credit-input"
              value={creditText}
              onChangeText={setCreditText}
              error={creditError}
              hint={copy.creditHint}
              onSubmitEditing={focusSavings}
            />
            <View style={styles.inputSeparator} />
            <AmountField
              inputRef={savingsRef}
              label={copy.savings}
              language={language}
              value={savingsText ?? savingsPercentLabel}
              onChangeText={setSavingsText}
              error={savingsError}
              unit="%"
              testID="savings-input"
              hint={savingsText === null ? copy.originalSavings : copy.customSavings}
            />
            {savingsText !== null ? (
              <Pressable accessibilityRole="button" accessibilityLabel={copy.resetSavings} onPress={() => setSavingsText(null)} style={{paddingVertical: 12}}>
                <Text style={{color: COLORS.orange, fontWeight: "700"}}>{copy.resetSavings}</Text>
              </Pressable>
            ) : null}
            <Text style={styles.inputFootnote}>{copy.decimalFootnote}</Text>
          </View>

          {storageError ? (
            <View style={styles.storageNotice}>
              <Text style={styles.storageNoticeText}>{copy.storageError}</Text>
            </View>
          ) : null}

          <View style={styles.sectionHeadingRow}>
            <View>
              <Text style={styles.sectionKicker}>{copy.distribution}</Text>
              <Text style={styles.sectionTitle}>{copy.assets}</Text>
            </View>
            <Text style={styles.sectionAside}>{copy.savings}: {savingsLabel} %</Text>
          </View>

          <View style={styles.metricsGrid}>
            <MetricCard
              label={copy.gross}
              value={result ? formatMoney(result.grossFunds) : "—"}
              detail={copy.grossDetail}
              testID="gross-funds"
            />
            <MetricCard
              label={copy.estimatedSavings}
              value={result ? formatMoney(result.estimatedSavings) : "—"}
              detail={savingsText === null ? copy.originalSavingsDetail : `${savingsLabel} % ${copy.positiveBalance}`}
              accent="orange"
              testID="estimated-savings"
            />
            <MetricCard
              label={copy.net}
              value={result ? formatMoney(result.netFunds) : "—"}
              detail={copy.netDetail}
              testID="net-funds"
            />
            <MetricCard
              label={copy.netDaily}
              value={result ? formatMoney(result.netPerRemainingDay) : "—"}
              detail={result ? substitute(result.daysRemaining === 1 ? copy.daysIncludedOne : copy.daysIncludedMany,{n:result.daysRemaining}) : copy.waiting}
              accent="orange"
              testID="net-per-day"
            />
          </View>

          <View style={styles.paceCard}>
            <View style={styles.paceHeadingRow}>
              <View>
                <Text style={styles.sectionKicker}>{copy.linear}</Text>
                <Text style={styles.paceTitle}>{copy.pace}</Text>
              </View>
              <View style={styles.clockMark}>
                <View style={styles.clockHandVertical} />
                <View style={styles.clockHandHorizontal} />
              </View>
            </View>
            <View style={styles.paceValuesRow}>
              <View style={styles.paceValueBlock}>
                <Text style={styles.paceValueLabel}>{copy.perHour}</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.paceValue} testID="hourly-pace">
                  {result ? formatMoney(result.hourlyPace) : "—"}
                </Text>
              </View>
              <View style={styles.paceValueDivider} />
              <View style={styles.paceValueBlock}>
                <Text style={styles.paceValueLabel}>{copy.per24Hours}</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit style={styles.paceValue} testID="daily-pace">
                  {result ? formatMoney(result.dailyPace) : "—"}
                </Text>
              </View>
            </View>
            <Text style={styles.paceFootnote}>{copy.paceFootnote}</Text>
          </View>

          <View style={styles.footerNote}>
            <View style={styles.footerRule} />
            <Text style={styles.footerText}>{copy.footer}</Text>
            <Text style={styles.footerSignature}>{copy.signature}</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: COLORS.cream },
  content: { paddingHorizontal: 20, gap: 0 },
  masthead: { marginBottom: 17 },
  brandRow: { flexDirection: "row", alignItems: "center", minHeight: 50 },
  brandMark: {
    width: 42,
    height: 42,
    borderRadius: 15,
    backgroundColor: COLORS.orange,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 11,
  },
  brandMarkInner: {
    width: 25,
    height: 25,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: COLORS.cream,
    overflow: "hidden",
  },
  brandWedgeVertical: { position: "absolute", left: 10, top: 0, bottom: 0, width: 1.5, backgroundColor: COLORS.cream },
  brandWedgeHorizontal: { position: "absolute", top: 10, left: 0, right: 0, height: 1.5, backgroundColor: COLORS.cream },
  brandLeaf: { position: "absolute", width: 8, height: 5, borderRadius: 6, backgroundColor: COLORS.evergreen, top: 7, right: 8, transform: [{ rotate: "-30deg" }] },
  brandTextBlock: { flex: 1 },
  brandOverline: { color: COLORS.orange, fontSize: 10, fontWeight: "800", letterSpacing: 1.5, marginBottom: 2 },
  brandName: { color: COLORS.evergreen, fontSize: 16, fontWeight: "800", letterSpacing: -0.35 },
  dateBadge: { borderRadius: 999, backgroundColor: COLORS.paperDeep, paddingVertical: 7, paddingHorizontal: 10, marginLeft: 7 },
  dateBadgeText: { color: COLORS.evergreen, fontSize: 11, fontWeight: "700" },
  dateText: { color: COLORS.evergreenMuted, fontSize: 13, fontWeight: "500", marginTop: 10, textTransform: "capitalize" },
  heroCard: { backgroundColor: COLORS.evergreen, borderRadius: 24, padding: 21, marginBottom: 25, overflow: "hidden" },
  heroTopline: { flexDirection: "row", alignItems: "center", gap: 8 },
  heroDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.orange },
  heroEyebrow: { color: COLORS.inkLight, fontSize: 10, fontWeight: "800", letterSpacing: 1.1 },
  heroAmount: { color: COLORS.cream, fontWeight: "800", letterSpacing: -1.6, marginTop: 13 },
  heroAmountNegative: { color: "#FFD1B6" },
  heroStatus: { color: COLORS.white, fontSize: 16, fontWeight: "700", marginTop: 4 },
  heroDetail: { color: "#D4E0D5", fontSize: 12, lineHeight: 18, marginTop: 5 },
  progressBlock: { marginTop: 18 },
  progressLabelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 7 },
  progressCaption: { color: "#C3D3C7", fontSize: 11, fontWeight: "600" },
  progressPercent: { color: COLORS.white, fontSize: 11, fontWeight: "700", fontVariant: ["tabular-nums"] },
  progressTrack: { height: 6, borderRadius: 99, backgroundColor: "#496158", overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 99, backgroundColor: COLORS.orange },
  sectionHeadingRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 11, marginTop: 1 },
  sectionKicker: { color: COLORS.orange, fontSize: 9, fontWeight: "800", letterSpacing: 1.2, marginBottom: 3 },
  sectionTitle: { color: COLORS.evergreen, fontSize: 21, lineHeight: 26, fontWeight: "800", letterSpacing: -0.45 },
  sectionAside: { color: COLORS.evergreenMuted, fontSize: 11, fontWeight: "600", paddingBottom: 3 },
  inputsCard: { backgroundColor: COLORS.paper, borderRadius: 20, borderWidth: 1, borderColor: COLORS.line, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, marginBottom: 24 },
  fieldBlock: { paddingVertical: 3 },
  fieldLabel: { color: COLORS.evergreen, fontSize: 13, fontWeight: "700", marginBottom: 7 },
  inputShell: { minHeight: 51, flexDirection: "row", alignItems: "center", backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.line, borderRadius: 14, paddingHorizontal: 13 },
  inputShellError: { borderColor: COLORS.error, backgroundColor: "#FFF9F6" },
  input: { flex: 1, minHeight: 50, color: COLORS.evergreen, fontSize: 18, fontWeight: "700", paddingVertical: 0, fontVariant: ["tabular-nums"] },
  currencySuffix: { color: COLORS.evergreenMuted, fontSize: 16, fontWeight: "700", marginLeft: 9 },
  fieldHint: { color: COLORS.evergreenMuted, fontSize: 11, lineHeight: 15, marginTop: 5 },
  fieldError: { color: COLORS.error, fontSize: 11, lineHeight: 15, marginTop: 5, fontWeight: "600" },
  inputSeparator: { height: 1, backgroundColor: COLORS.line, marginVertical: 11 },
  inputFootnote: { color: COLORS.evergreenMuted, fontSize: 10, marginTop: 9 },
  storageNotice: { borderRadius: 12, backgroundColor: COLORS.errorPale, padding: 11, marginTop: -12, marginBottom: 18 },
  storageNoticeText: { color: COLORS.error, fontSize: 11, lineHeight: 16 },
  metricsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 22 },
  metricCard: { flexBasis: "48%", flexGrow: 1, minWidth: 140, backgroundColor: COLORS.paper, borderRadius: 18, borderWidth: 1, borderColor: COLORS.line, padding: 14, minHeight: 119 },
  metricMark: { width: 18, height: 4, borderRadius: 4, backgroundColor: COLORS.evergreen, marginBottom: 11 },
  metricMarkOrange: { backgroundColor: COLORS.orange },
  metricLabel: { color: COLORS.evergreenMuted, fontSize: 11, fontWeight: "700", marginBottom: 5 },
  metricValue: { color: COLORS.evergreen, fontSize: 19, fontWeight: "800", letterSpacing: -0.5 },
  metricDetail: { color: COLORS.evergreenMuted, fontSize: 10, lineHeight: 14, marginTop: 5 },
  paceCard: { backgroundColor: COLORS.orangePale, borderRadius: 20, borderWidth: 1, borderColor: "#F1D1B7", padding: 17, marginBottom: 21 },
  paceHeadingRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  paceTitle: { color: COLORS.evergreen, fontSize: 20, fontWeight: "800", letterSpacing: -0.4 },
  clockMark: { width: 35, height: 35, borderRadius: 18, borderWidth: 2, borderColor: COLORS.orange, justifyContent: "center", alignItems: "center" },
  clockHandVertical: { position: "absolute", top: 8, width: 2, height: 10, borderRadius: 2, backgroundColor: COLORS.evergreen },
  clockHandHorizontal: { position: "absolute", top: 16, left: 16, width: 8, height: 2, borderRadius: 2, backgroundColor: COLORS.evergreen },
  paceValuesRow: { flexDirection: "row", alignItems: "center", marginTop: 16 },
  paceValueBlock: { flex: 1 },
  paceValueDivider: { width: 1, height: 42, backgroundColor: "#E9C9AF", marginHorizontal: 13 },
  paceValueLabel: { color: COLORS.evergreenMuted, fontSize: 11, fontWeight: "700", marginBottom: 4 },
  paceValue: { color: COLORS.evergreen, fontSize: 20, fontWeight: "800", letterSpacing: -0.5 },
  paceFootnote: { color: COLORS.evergreenMuted, fontSize: 10, lineHeight: 15, marginTop: 11 },
  footerNote: { alignItems: "center", paddingHorizontal: 7, paddingTop: 2 },
  footerRule: { width: 38, height: 2, borderRadius: 1, backgroundColor: COLORS.orange, marginBottom: 11 },
  footerText: { color: COLORS.evergreenMuted, fontSize: 11, lineHeight: 17, textAlign: "center" },
  footerSignature: { color: COLORS.orange, fontSize: 8, letterSpacing: 1.25, fontWeight: "800", marginTop: 12, textAlign: "center" },
});
