import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { fetchGamingNews, type NewsArticle } from '@/services/newsService';
import { fetchStoreOffers, storeUrl, type StoreOffer } from '@/services/storeService';
import { openWebLink } from '@/services/linkService';
import { soundService } from '@/services/soundService';
import { useTranslation } from '@/contexts/LanguageContext';

export default function ExploreScreen() {
  const router = useRouter();
  const { t, language } = useTranslation();
  const [news, setNews] = useState<NewsArticle[]>([]);
  const [offers, setOffers] = useState<StoreOffer[]>([]);
  const [loading, setLoading] = useState(true);

  const loadExploreData = useCallback(async () => {
    setLoading(true);
    try {
      const [newsItems, storeItems] = await Promise.all([
        fetchGamingNews().catch(() => []),
        fetchStoreOffers(false, language).catch(() => []),
      ]);
      setNews(newsItems.slice(0, 12));
      setOffers(storeItems.slice(0, 12));
    } finally {
      setLoading(false);
    }
  }, [language]);

  useEffect(() => {
    loadExploreData();
  }, [loadExploreData]);

  const handleBackHome = () => {
    soundService.playBack?.();
    router.replace('/');
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={handleBackHome} activeOpacity={0.75}>
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
          <Text style={styles.backText}>{t('nav.home')}</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('shop.browse')}</Text>
        <TouchableOpacity style={styles.refreshButton} onPress={loadExploreData} activeOpacity={0.75}>
          <Ionicons name="refresh" size={18} color="rgba(255,255,255,0.85)" />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.loadingState}>
          <ActivityIndicator size="large" color="#3B82F6" />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {offers.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>PlayStation Store · {t('shop.deals')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                {offers.map((offer) => (
                  <TouchableOpacity
                    key={offer.id}
                    style={styles.offerCard}
                    activeOpacity={0.8}
                    onPress={() => {
                      soundService.playActivation?.();
                      openWebLink(storeUrl(offer.url, language));
                    }}
                  >
                    <Image source={{ uri: offer.image }} style={styles.offerImage} contentFit="cover" />
                    <View style={styles.offerMeta}>
                      <Text style={styles.cardTitle} numberOfLines={1}>
                        {offer.title}
                      </Text>
                      <View style={styles.priceRow}>
                        <Text style={styles.priceText}>{offer.price}</Text>
                        {offer.discountPercent ? (
                          <View style={styles.discountBadge}>
                            <Text style={styles.discountText}>-{offer.discountPercent}%</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {news.length > 0 && (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Gaming News</Text>
              <View style={styles.newsGrid}>
                {news.map((article, index) => (
                  <TouchableOpacity
                    key={`${article.url}-${index}`}
                    style={styles.newsCard}
                    activeOpacity={0.8}
                    onPress={() => {
                      soundService.playActivation?.();
                      openWebLink(article.url);
                    }}
                  >
                    <Image source={{ uri: article.urlToImage }} style={styles.newsImage} contentFit="cover" />
                    <View style={styles.newsMeta}>
                      <Text style={styles.newsSource} numberOfLines={1}>
                        {article.source?.name || 'News'}
                      </Text>
                      <Text style={styles.cardTitle} numberOfLines={2}>
                        {article.title}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0F1A',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 32,
    paddingTop: 24,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  backText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'SSTMedium',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontFamily: 'SSTBold',
    letterSpacing: 0.4,
  },
  refreshButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  loadingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 32,
    gap: 28,
  },
  section: {
    gap: 14,
  },
  sectionTitle: {
    color: '#E2E8F0',
    fontSize: 18,
    fontFamily: 'SSTMedium',
  },
  row: {
    gap: 16,
  },
  offerCard: {
    width: 280,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  offerImage: {
    width: '100%',
    height: 148,
    backgroundColor: '#111827',
  },
  offerMeta: {
    padding: 12,
    gap: 6,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  priceText: {
    color: '#93C5FD',
    fontSize: 14,
    fontFamily: 'SSTMedium',
  },
  discountBadge: {
    backgroundColor: '#2563EB',
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  discountText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: 'SSTBold',
  },
  newsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  newsCard: {
    width: 310,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  newsImage: {
    width: '100%',
    height: 160,
    backgroundColor: '#111827',
  },
  newsMeta: {
    padding: 12,
    gap: 6,
  },
  newsSource: {
    color: '#60A5FA',
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    fontFamily: 'SSTMedium',
  },
  cardTitle: {
    color: '#F8FAFC',
    fontSize: 14,
    fontFamily: 'SSTMedium',
  },
});
